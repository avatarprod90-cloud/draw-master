import {
  useEffect,
  useRef,
  useState,
  type FormEvent,
  type PointerEvent as ReactPointerEvent,
} from 'react';
import {
  ArrowLeft,
  ArrowRight,
  Banknote,
  Eye,
  EyeOff,
  FileText,
  KeyRound,
  Lock,
  ReceiptText,
  ShieldCheck,
  User,
  X,
} from 'lucide-react';
import type { AuthStatus, AuthUser, PublicEntryVerifyResult } from '../types.ts';
import { ApiError, api, setAuthToken } from '../lib/api.ts';
import { BrandLogo } from './BrandLogo.tsx';

export type AdminPortalTab = 'punter' | 'sadmin' | 'admin';

interface AuthScreenProps {
  open: boolean;
  portalTab: AdminPortalTab;
  onPortalTabChange: (tab: AdminPortalTab) => void;
  onClose: () => void;
  authStatus: AuthStatus;
  onAuthenticated: (user: AuthUser) => void;
  onPunterVerified?: (user: AuthUser, verifiedEntry: PublicEntryVerifyResult) => void;
  onRefreshStatus: () => Promise<void> | void;
}

export function AuthScreen({
  open,
  portalTab,
  onPortalTabChange,
  onClose,
  authStatus,
  onAuthenticated,
  onPunterVerified,
  onRefreshStatus,
}: AuthScreenProps) {
  const dragStartRef = useRef<{ x: number; y: number } | null>(null);
  const [dragDeltaX, setDragDeltaX] = useState<number | null>(null);

  const [adminEmail, setAdminEmail] = useState(authStatus.adminEmailHint || '');
  const [adminPassword, setAdminPassword] = useState('');
  const [showAdminPassword, setShowAdminPassword] = useState(false);
  const [adminError, setAdminError] = useState<string | null>(null);
  const [adminSubmitting, setAdminSubmitting] = useState(false);

  const [resetModalMode, setResetModalMode] = useState<'forgot' | 'verify' | null>(null);
  const [resetEmail, setResetEmail] = useState('');
  const [resetToken, setResetToken] = useState('');
  const [resetNewPassword, setResetNewPassword] = useState('');
  const [resetConfirmPassword, setResetConfirmPassword] = useState('');
  const [resetBusy, setResetBusy] = useState(false);
  const [resetError, setResetError] = useState<string | null>(null);
  const [resetSuccess, setResetSuccess] = useState<string | null>(null);

  const [privacyModalOpen, setPrivacyModalOpen] = useState(false);
  const [showAdvert, setShowAdvert] = useState(false);

  const isBootstrap = authStatus.needsBootstrap;

  useEffect(() => {
    if (!open) {
      setShowAdvert(false);
      return;
    }
    if (showAdvert || resetModalMode || privacyModalOpen) {
      return;
    }

    const ADVERT_TIMEOUT_MS = 3 * 60 * 1000;
    let timerId = window.setTimeout(() => {
      setShowAdvert(true);
    }, ADVERT_TIMEOUT_MS);

    const resetTimer = () => {
      window.clearTimeout(timerId);
      timerId = window.setTimeout(() => {
        setShowAdvert(true);
      }, ADVERT_TIMEOUT_MS);
    };

    const activityEvents: Array<keyof WindowEventMap> = [
      'pointerdown',
      'keydown',
      'touchstart',
      'input',
    ];
    for (const evt of activityEvents) {
      window.addEventListener(evt, resetTimer, { passive: true });
    }

    return () => {
      window.clearTimeout(timerId);
      for (const evt of activityEvents) {
        window.removeEventListener(evt, resetTimer);
      }
    };
  }, [open, showAdvert, resetModalMode, privacyModalOpen]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (showAdvert) setShowAdvert(false);
        else if (resetModalMode) setResetModalMode(null);
        else if (privacyModalOpen) setPrivacyModalOpen(false);
        else onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, showAdvert, resetModalMode, privacyModalOpen, onClose]);

  function handlePointerDown(e: ReactPointerEvent<HTMLDivElement>) {
    if (!open) return;
    const target = e.target as HTMLElement | null;
    if (target && target.closest('input, textarea, select, button, a')) {
      return;
    }
    dragStartRef.current = { x: e.clientX, y: e.clientY };
    setDragDeltaX(0);
  }

  function handlePointerMove(e: ReactPointerEvent<HTMLDivElement>) {
    if (!dragStartRef.current) return;
    const dx = e.clientX - dragStartRef.current.x;
    const dy = e.clientY - dragStartRef.current.y;
    if (Math.abs(dy) > Math.abs(dx) && Math.abs(dx) < 20) {
      dragStartRef.current = null;
      setDragDeltaX(null);
      return;
    }
    setDragDeltaX(Math.min(0, dx));
  }

  function handlePointerUp(e: ReactPointerEvent<HTMLDivElement>) {
    if (!dragStartRef.current) return;
    const dx = e.clientX - dragStartRef.current.x;
    dragStartRef.current = null;
    setDragDeltaX(null);

    if (dx < -65) {
      onClose();
    }
  }

  async function handleAdminSubmit(e: FormEvent) {
    e.preventDefault();
    setAdminError(null);

    setAdminSubmitting(true);
    try {
      const result = await api.post<{ token: string; user: AuthUser }>('/api/auth/login', {
        email: adminEmail.trim(),
        password: adminPassword,
        portal: portalTab,
      });
      setAuthToken(result.token);
      onAuthenticated(result.user);
      void onRefreshStatus();
    } catch (err) {
      setAdminError(err instanceof ApiError ? err.message : 'Authentication failed');
    } finally {
      setAdminSubmitting(false);
    }
  }

  async function handleResetSubmit(e: FormEvent) {
    e.preventDefault();
    setResetError(null);
    setResetSuccess(null);

    if (resetModalMode === 'verify' && resetNewPassword !== resetConfirmPassword) {
      setResetError('New passwords do not match.');
      return;
    }

    setResetBusy(true);
    try {
      if (resetModalMode === 'forgot') {
        const res = await api.post<{ message: string }>('/api/auth/request-reset', {
          email: resetEmail.trim(),
        });
        setResetSuccess(res.message);
      } else if (resetModalMode === 'verify') {
        const res = await api.post<{ message: string }>('/api/auth/verify-token-reset', {
          email: resetEmail.trim(),
          token: resetToken.trim(),
          newPassword: resetNewPassword,
        });
        setResetSuccess(res.message);
        setResetToken('');
        setResetNewPassword('');
        setResetConfirmPassword('');
      }
    } catch (err) {
      setResetError(err instanceof ApiError ? err.message : 'Reset request failed');
    } finally {
      setResetBusy(false);
    }
  }


  const slideTransformStyle =
    dragDeltaX !== null
      ? {
          transform: `translateX(${Math.min(0, dragDeltaX)}px)`,
          transition: 'none',
        }
      : undefined;

  return (
    <>
      <div
        role="dialog"
        aria-modal={open}
        aria-hidden={!open}
        aria-label="SAdmin and Admin Sign In Portal"
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        style={slideTransformStyle}
        className={`fixed inset-0 z-40 bg-[#040914] flex flex-col md:flex-row overflow-y-auto md:overflow-hidden transition-transform duration-300 ease-out ${
          open ? 'translate-x-0' : '-translate-x-full pointer-events-none'
        }`}
      >
        {showAdvert ? (
          <button
            type="button"
            onClick={() => setShowAdvert(false)}
            aria-label="Enter Your Draws Here — Tap to continue"
            className="relative w-full h-full flex-1 bg-[#040914] overflow-hidden cursor-pointer focus:outline-none group"
          >
            <img
              src="/assets/aistudio/image_20992199.png"
              alt="DRAWMASTER — Enter Your Draws Here"
              className="w-full h-full object-cover object-center transition-transform duration-300 group-hover:scale-[1.01]"
            />
          </button>
        ) : (
          <>
            <div className="relative md:w-[31%] lg:w-[27%] min-h-[112px] sm:min-h-[152px] md:min-h-screen overflow-hidden shrink-0 bg-[#071535]">
          <svg
            viewBox="0 0 600 900"
            preserveAspectRatio="none"
            className="absolute inset-0 w-full h-full pointer-events-none"
            aria-hidden="true"
          >
            <polygon points="0,0 440,0 190,320 0,210" fill="#1749b8" />
            <polygon points="440,0 600,0 600,260 220,390" fill="#0d2a6e" />
            <polygon points="0,200 310,120 440,420 120,560 0,470" fill="#1d56d4" opacity="0.92" />
            <polygon points="440,260 600,190 600,560 240,430" fill="#0a2054" />
            <polygon points="110,550 510,360 600,660 260,900 180,900" fill="#061435" />
            <polygon points="0,460 210,540 320,900 0,900" fill="#103692" />
            <line
              x1="210"
              y1="445"
              x2="600"
              y2="275"
              stroke="#f6ca45"
              strokeOpacity="0.65"
              strokeWidth="1.5"
            />
          </svg>

          <div className="relative z-10 flex flex-wrap md:flex-col items-center md:items-end justify-center sm:justify-end gap-2.5 sm:gap-5 md:gap-7 px-4 sm:px-6 py-4 sm:py-6 md:px-7 lg:px-8 h-full md:justify-center">
            <button
              type="button"
              onClick={() => {
                setShowAdvert(false);
                onPortalTabChange('sadmin');
                setAdminError(null);
              }}
              className={`min-h-[40px] px-2 inline-flex items-center gap-2 font-display text-xs sm:text-sm font-bold tracking-[0.2em] sm:tracking-[0.22em] py-1.5 transition-colors cursor-pointer ${
                portalTab === 'sadmin' ? 'text-white' : 'text-slate-300/80 hover:text-white'
              }`}
            >
              {portalTab === 'sadmin' && (
                <span className="w-2.5 h-2.5 rounded-full betlink-gold-dot" />
              )}
              <span>SADMIN</span>
            </button>

            <button
              type="button"
              onClick={() => {
                setShowAdvert(false);
                onPortalTabChange('admin');
                setAdminError(null);
              }}
              className={`min-h-[40px] px-2 inline-flex items-center gap-2 font-display text-xs sm:text-sm font-bold tracking-[0.2em] sm:tracking-[0.22em] py-1.5 transition-colors cursor-pointer ${
                portalTab === 'admin' ? 'text-white' : 'text-slate-300/80 hover:text-white'
              }`}
            >
              {portalTab === 'admin' && (
                <span className="w-2.5 h-2.5 rounded-full betlink-gold-dot" />
              )}
              <span>ADMIN</span>
            </button>

            {portalTab !== 'punter' && (
              <button
                type="button"
                onClick={() => {
                  setShowAdvert(false);
                  onPortalTabChange('punter');
                  setAdminError(null);
                }}
                className="min-h-[40px] px-2 inline-flex items-center gap-2 font-display text-xs font-bold tracking-[0.16em] sm:tracking-[0.18em] py-1.5 text-amber-300/90 hover:text-amber-200 transition-colors cursor-pointer"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                <span>SCAN / CASH</span>
              </button>
            )}
          </div>
        </div>

        <div className="flex-1 bg-[#040914] flex flex-col justify-between md:overflow-y-auto relative min-w-0">
          <div className="flex-1 flex flex-col justify-between p-4 sm:p-10 lg:p-14">
              <div className="hidden md:block" />

              {portalTab === 'punter' ? (
            <div className="w-full max-w-xl mx-auto">
              <div className="flex flex-col items-center text-center">
                <BrandLogo size="md" subtitle="PROMOTIONAL DRAW PLATFORM" />
                <p className="text-xs sm:text-sm text-slate-400 mt-4">
                  Choose Scan or Cash below
                </p>

                <div className="mt-5 sm:mt-7 grid grid-cols-2 gap-3 min-[380px]:gap-4 sm:gap-7">
                  <button
                    type="button"
                    onClick={() => {
                      onClose();
                    }}
                    className="group flex flex-col items-center gap-2.5 sm:gap-3 cursor-pointer focus:outline-none"
                  >
                    <div className="w-28 h-28 min-[360px]:w-32 min-[360px]:h-32 sm:w-44 sm:h-44 rounded-2xl sm:rounded-3xl betlink-gold-frame p-[3px] group-hover:-translate-y-0.5 transition-transform duration-200">
                      <div className="w-full h-full rounded-[13px] sm:rounded-[21px] bg-[#020612] p-1.5">
                        <div className="w-full h-full rounded-[9px] sm:rounded-[15px] betlink-gold-ring flex items-center justify-center bg-gradient-to-b from-[#07112a] to-[#02050d] group-hover:from-[#0b1b42] transition-colors">
                          <ReceiptText className="w-9 h-9 sm:w-12 sm:h-12 text-[#fff5cc] stroke-[1.75] drop-shadow-[0_2px_6px_rgba(246,202,69,0.45)]" />
                        </div>
                      </div>
                    </div>
                    <span className="font-display text-sm sm:text-base font-extrabold tracking-wide text-gold-3d group-hover:brightness-110 transition-all">
                      Scan
                    </span>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      onClose();
                    }}
                    className="group flex flex-col items-center gap-2.5 sm:gap-3 cursor-pointer focus:outline-none"
                  >
                    <div className="w-28 h-28 min-[360px]:w-32 min-[360px]:h-32 sm:w-44 sm:h-44 rounded-2xl sm:rounded-3xl betlink-gold-frame p-[3px] group-hover:-translate-y-0.5 transition-transform duration-200">
                      <div className="w-full h-full rounded-[13px] sm:rounded-[21px] bg-[#020612] p-1.5">
                        <div className="w-full h-full rounded-[9px] sm:rounded-[15px] betlink-gold-ring flex items-center justify-center bg-gradient-to-b from-[#07112a] to-[#02050d] group-hover:from-[#0b1b42] transition-colors">
                          <Banknote className="w-9 h-9 sm:w-12 sm:h-12 text-[#fff5cc] stroke-[1.75] drop-shadow-[0_2px_6px_rgba(246,202,69,0.45)]" />
                        </div>
                      </div>
                    </div>
                    <span className="font-display text-sm sm:text-base font-extrabold tracking-wide text-gold-3d group-hover:brightness-110 transition-all">
                      Cash
                    </span>
                  </button>
                </div>
              </div>

              <div className="max-w-md mx-auto mt-7 sm:mt-8 pt-4 border-t border-slate-800/90 flex flex-wrap items-center justify-center sm:justify-between gap-2 sm:gap-3 text-xs text-slate-400">
                <button
                  type="button"
                  onClick={() => {
                    setResetEmail(adminEmail);
                    setResetError(null);
                    setResetSuccess(null);
                    setResetModalMode('verify');
                  }}
                  className="min-h-[38px] py-1.5 hover:text-slate-200 transition-colors cursor-pointer"
                >
                  Have a reset token? <span className="text-slate-200">Verify email token</span>
                </button>
                <button
                  type="button"
                  onClick={() => setPrivacyModalOpen(true)}
                  className="min-h-[38px] py-1.5 inline-flex items-center gap-1.5 hover:text-slate-200 transition-colors cursor-pointer"
                >
                  <FileText className="w-3.5 h-3.5 text-slate-400" />
                  <span>Privacy, POPIA &amp; Terms</span>
                </button>
              </div>
            </div>
          ) : (
            <div className="w-full max-w-md mx-auto">
              <div className="flex flex-col items-center text-center mb-6 sm:mb-8">
                <BrandLogo
                  size="md"
                  subtitle={portalTab === 'sadmin' ? 'SADMIN PLATFORM' : 'ADMIN PLATFORM'}
                />
                <p className="text-xs text-slate-400 mt-3">
                  {portalTab === 'sadmin'
                    ? 'Super Administrator governance, limits & PostgreSQL operations'
                    : 'Campaign & draw operations governed by SAdmin limits'}
                </p>
              </div>

              {adminError && (
                <div
                  role="alert"
                  className="mb-5 rounded-lg bg-red-950/70 border border-red-500/40 px-3.5 py-2.5 text-xs text-red-200"
                >
                  {adminError}
                </div>
              )}

              <form onSubmit={handleAdminSubmit} className="space-y-5 sm:space-y-6">
                <div className="relative border-b border-slate-800 focus-within:border-sky-400 transition-colors">
                  <User className="w-4 h-4 text-slate-500 absolute left-0 top-1/2 -translate-y-1/2" />
                  <input
                    type="email"
                    value={adminEmail}
                    onChange={(e) => setAdminEmail(e.target.value)}
                    placeholder="Email Address (optional)"
                    className="w-full bg-transparent pl-7 pr-2 py-3 sm:py-2.5 text-sm text-white placeholder:text-slate-500 focus:outline-none"
                  />
                </div>

                <div className="relative border-b border-slate-800 focus-within:border-sky-400 transition-colors">
                  <Lock className="w-4 h-4 text-slate-500 absolute left-0 top-1/2 -translate-y-1/2" />
                  <input
                    type={showAdminPassword ? 'text' : 'password'}
                    value={adminPassword}
                    onChange={(e) => setAdminPassword(e.target.value)}
                    placeholder="Password (optional)"
                    className="w-full bg-transparent pl-7 pr-11 py-3 sm:py-2.5 text-sm text-white placeholder:text-slate-500 focus:outline-none"
                  />
                  <button
                    type="button"
                    onClick={() => setShowAdminPassword((s) => !s)}
                    aria-label={showAdminPassword ? 'Hide password' : 'Show password'}
                    className="absolute right-0 top-1/2 -translate-y-1/2 min-h-[40px] min-w-[40px] inline-flex items-center justify-center p-2 text-slate-400 hover:text-white cursor-pointer"
                  >
                    {showAdminPassword ? (
                      <EyeOff className="w-4 h-4" />
                    ) : (
                      <Eye className="w-4 h-4" />
                    )}
                  </button>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
                  {!isBootstrap ? (
                    <button
                      type="button"
                      onClick={() => {
                        setResetEmail(adminEmail);
                        setResetError(null);
                        setResetSuccess(null);
                        setResetModalMode('forgot');
                      }}
                      className="min-h-[40px] text-xs font-bold text-gold-3d hover:brightness-110 transition-all cursor-pointer py-1.5"
                    >
                      Forgot Password?
                    </button>
                  ) : (
                    <span className="text-[11px] text-slate-400">
                      Press Login for {portalTab === 'sadmin' ? 'SAdmin' : 'Admin'} access
                    </span>
                  )}

                  <button
                    type="submit"
                    disabled={adminSubmitting}
                    className="betlink-gold-btn rounded-full min-h-[42px] px-7 py-2.5 text-xs font-extrabold tracking-widest inline-flex items-center justify-center gap-2 cursor-pointer disabled:opacity-60"
                  >
                    <span>{adminSubmitting ? 'SIGNING IN...' : 'LOGIN'}</span>
                    <ArrowRight className="w-3.5 h-3.5" />
                  </button>
                </div>
              </form>

              <div className="mt-7 sm:mt-8 pt-4 border-t border-slate-800/90 flex flex-wrap items-center justify-center sm:justify-between gap-2 sm:gap-3 text-xs text-slate-400">
                <button
                  type="button"
                  onClick={() => {
                    setResetEmail(adminEmail);
                    setResetError(null);
                    setResetSuccess(null);
                    setResetModalMode('verify');
                  }}
                  className="min-h-[38px] py-1.5 hover:text-slate-200 transition-colors cursor-pointer"
                >
                  Have a reset token? <span className="text-slate-200">Verify email token</span>
                </button>
                <button
                  type="button"
                  onClick={() => setPrivacyModalOpen(true)}
                  className="min-h-[38px] py-1.5 inline-flex items-center gap-1.5 hover:text-slate-200 transition-colors cursor-pointer"
                >
                  <FileText className="w-3.5 h-3.5 text-slate-400" />
                  <span>Privacy, POPIA &amp; Terms</span>
                </button>
              </div>
            </div>
          )}

          <div className="pt-6 sm:pt-8 text-center">
            <div className="inline-flex flex-wrap items-center justify-center gap-2 text-xs text-slate-500 leading-relaxed">
              <ShieldCheck className="w-4 h-4 text-sky-400/80 shrink-0" />
              <span>Server-verified sessions · Role-isolated SAdmin &amp; Admin portals</span>
            </div>
          </div>
          </div>
        </div>
          </>
        )}
      </div>

      {resetModalMode && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-black/80 backdrop-blur-xs overflow-y-auto">
          <div className="w-full max-w-md max-h-[92dvh] overflow-y-auto my-auto betlink-card rounded-2xl p-4 sm:p-6 space-y-4">
            <div className="flex items-start justify-between gap-3 border-b border-slate-800 pb-3">
              <div className="flex items-center gap-2 min-w-0">
                <KeyRound className="w-5 h-5 text-amber-400 shrink-0" />
                <h3 className="font-display text-base sm:text-lg font-bold text-white truncate">
                  {resetModalMode === 'forgot'
                    ? 'Request Password Reset'
                    : 'Verify Email Reset Token'}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setResetModalMode(null)}
                aria-label="Close password reset dialog"
                className="min-h-[40px] min-w-[40px] inline-flex items-center justify-center p-2 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 cursor-pointer shrink-0"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {resetError && (
              <div
                role="alert"
                className="rounded-lg bg-red-950/70 border border-red-500/40 px-3 py-2 text-xs text-red-200"
              >
                {resetError}
              </div>
            )}
            {resetSuccess && (
              <div className="rounded-lg bg-emerald-950/70 border border-emerald-500/40 px-3 py-2 text-xs text-emerald-200">
                {resetSuccess}
              </div>
            )}

            <form onSubmit={handleResetSubmit} className="space-y-3">
              <div>
                <label className="block text-xs text-slate-300 mb-1">Registered Email</label>
                <input
                  type="email"
                  required
                  value={resetEmail}
                  onChange={(e) => setResetEmail(e.target.value)}
                  placeholder="name@domain.com"
                  className="w-full rounded-lg bg-slate-950/80 border border-slate-700 px-3 py-2 text-sm text-white focus:outline-none focus:border-sky-400"
                />
              </div>

              {resetModalMode === 'verify' && (
                <>
                  <div>
                    <label className="block text-xs text-slate-300 mb-1">Reset Token</label>
                    <input
                      type="text"
                      required
                      value={resetToken}
                      onChange={(e) => setResetToken(e.target.value.toUpperCase())}
                      placeholder="Enter token issued by SAdmin"
                      className="w-full rounded-lg bg-slate-950/80 border border-slate-700 px-3 py-2 text-sm text-white font-mono-tabular focus:outline-none focus:border-sky-400"
                    />
                  </div>
                  <div>
                    <label className="block text-xs text-slate-300 mb-1">
                      New Password (min 8 chars)
                    </label>
                    <input
                      type="password"
                      required
                      minLength={8}
                      value={resetNewPassword}
                      onChange={(e) => setResetNewPassword(e.target.value)}
                      placeholder="New password"
                      className="w-full rounded-lg bg-slate-950/80 border border-slate-700 px-3 py-2 text-sm text-white focus:outline-none focus:border-sky-400"
                    />
                  </div>
                  <div>
                    <label className="block text-xs text-slate-300 mb-1">Confirm New Password</label>
                    <input
                      type="password"
                      required
                      minLength={8}
                      value={resetConfirmPassword}
                      onChange={(e) => setResetConfirmPassword(e.target.value)}
                      placeholder="Re-enter password"
                      className="w-full rounded-lg bg-slate-950/80 border border-slate-700 px-3 py-2 text-sm text-white focus:outline-none focus:border-sky-400"
                    />
                  </div>
                </>
              )}

              <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => {
                    setResetError(null);
                    setResetSuccess(null);
                    setResetModalMode(resetModalMode === 'forgot' ? 'verify' : 'forgot');
                  }}
                  className="min-h-[40px] text-xs font-semibold text-sky-300 hover:text-sky-200 cursor-pointer py-1.5"
                >
                  {resetModalMode === 'forgot'
                    ? 'Already have a token?'
                    : 'Request a new reset'}
                </button>
                <button
                  type="submit"
                  disabled={resetBusy}
                  className="min-h-[40px] betlink-gold-btn px-4 py-2 rounded-lg text-xs font-bold cursor-pointer disabled:opacity-60"
                >
                  {resetBusy
                    ? 'Submitting...'
                    : resetModalMode === 'forgot'
                      ? 'Log Reset Request'
                      : 'Reset Password'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {privacyModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-black/80 backdrop-blur-xs overflow-y-auto">
          <div className="w-full max-w-lg max-h-[92dvh] overflow-y-auto my-auto betlink-card rounded-2xl p-4 sm:p-6 space-y-4">
            <div className="flex items-start justify-between gap-3 border-b border-slate-800 pb-3">
              <div className="min-w-0">
                <p className="text-xs font-mono-tabular text-sky-300">COMPLIANCE NOTICE</p>
                <h3 className="font-display text-base sm:text-lg font-bold text-white">
                  Privacy, POPIA &amp; Promotional Draw Terms
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setPrivacyModalOpen(false)}
                aria-label="Close privacy dialog"
                className="min-h-[40px] min-w-[40px] inline-flex items-center justify-center p-2 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 cursor-pointer shrink-0"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="space-y-3 text-xs sm:text-sm text-slate-300 leading-relaxed max-h-72 overflow-y-auto pr-1">
              <p>
                <strong className="text-white">POPIA Data Protection:</strong> Customer entry records
                and prize verification logs are stored strictly within the dedicated DRAWMASTER
                PostgreSQL database for promotional eligibility validation, winner notification, and
                statutory audit compliance.
              </p>
              <p>
                <strong className="text-white">Age &amp; Eligibility:</strong> All entrants must be 18
                years or older and satisfy campaign-specific qualifying bet or loyalty rules.
                Approved winner listings mask personal names publicly while retaining full audit
                receipts for verification.
              </p>
              <p>
                <strong className="text-white">Auditable Random Selection:</strong> Winners are
                drawn using a cryptographically secure random number generator (CSPRNG) and approved
                by authorized Administrators or Super Administrators before prize issuance.
              </p>
            </div>
            <div className="flex justify-end">
              <button
                type="button"
                onClick={() => setPrivacyModalOpen(false)}
                className="min-h-[40px] px-4 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs font-semibold text-white cursor-pointer"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
