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
  Eye,
  EyeOff,
  FileText,
  KeyRound,
  Lock,
  ShieldCheck,
  User,
  X,
} from 'lucide-react';
import type { AuthStatus, AuthUser } from '../types.ts';
import { ApiError, api, setAuthToken } from '../lib/api.ts';
import { BrandLogo } from './BrandLogo.tsx';

export type AdminPortalTab = 'sadmin' | 'admin';

interface AuthScreenProps {
  open: boolean;
  portalTab: AdminPortalTab;
  onPortalTabChange: (tab: AdminPortalTab) => void;
  onClose: () => void;
  authStatus: AuthStatus;
  onAuthenticated: (user: AuthUser) => void;
  onRefreshStatus: () => Promise<void> | void;
}

export function AuthScreen({
  open,
  portalTab,
  onPortalTabChange,
  onClose,
  authStatus,
  onAuthenticated,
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

  const isBootstrap = authStatus.needsBootstrap;

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (resetModalMode) setResetModalMode(null);
        else if (privacyModalOpen) setPrivacyModalOpen(false);
        else onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, resetModalMode, privacyModalOpen, onClose]);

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
        className={`fixed inset-0 z-40 bg-[#040914] flex flex-col md:flex-row transition-transform duration-300 ease-out ${
          open ? 'translate-x-0' : '-translate-x-full pointer-events-none'
        }`}
      >
        <div className="relative md:w-[41%] min-h-[190px] md:min-h-screen overflow-hidden shrink-0 bg-[#071535]">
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

          <div className="relative z-10 p-4 sm:p-6">
            <button
              type="button"
              onClick={onClose}
              className="inline-flex items-center gap-2 px-3 py-1.5 rounded-lg bg-[#040914]/65 hover:bg-[#040914]/90 border border-sky-300/25 text-xs font-semibold text-slate-200 transition-colors cursor-pointer"
            >
              <ArrowLeft className="w-3.5 h-3.5 text-sky-300" />
              <span>Back to Punter Portal</span>
            </button>
          </div>

          <div className="relative z-10 flex md:flex-col items-end justify-end gap-5 md:gap-7 px-6 pb-6 md:px-10 md:pb-0 md:h-[calc(100%-140px)] md:justify-center">
            <button
              type="button"
              onClick={() => {
                onPortalTabChange('sadmin');
                setAdminError(null);
              }}
              className={`inline-flex items-center gap-2.5 font-display text-xs sm:text-sm font-bold tracking-[0.22em] transition-colors cursor-pointer ${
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
                onPortalTabChange('admin');
                setAdminError(null);
              }}
              className={`inline-flex items-center gap-2.5 font-display text-xs sm:text-sm font-bold tracking-[0.22em] transition-colors cursor-pointer ${
                portalTab === 'admin' ? 'text-white' : 'text-slate-300/80 hover:text-white'
              }`}
            >
              {portalTab === 'admin' && (
                <span className="w-2.5 h-2.5 rounded-full betlink-gold-dot" />
              )}
              <span>ADMIN</span>
            </button>
          </div>
        </div>

        <div className="flex-1 bg-[#040914] flex flex-col justify-between p-6 sm:p-10 lg:p-14 overflow-y-auto">
          <div className="hidden md:block" />

          <div className="w-full max-w-md mx-auto">
            <div className="flex flex-col items-center text-center mb-8">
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

            <form onSubmit={handleAdminSubmit} className="space-y-6">
              <div className="relative border-b border-slate-800 focus-within:border-sky-400 transition-colors">
                <User className="w-4 h-4 text-slate-500 absolute left-0 top-1/2 -translate-y-1/2" />
                <input
                  type="email"
                  value={adminEmail}
                  onChange={(e) => setAdminEmail(e.target.value)}
                  placeholder="Email Address (optional)"
                  className="w-full bg-transparent pl-7 pr-2 py-2.5 text-sm text-white placeholder:text-slate-500 focus:outline-none"
                />
              </div>

              <div className="relative border-b border-slate-800 focus-within:border-sky-400 transition-colors">
                <Lock className="w-4 h-4 text-slate-500 absolute left-0 top-1/2 -translate-y-1/2" />
                <input
                  type={showAdminPassword ? 'text' : 'password'}
                  value={adminPassword}
                  onChange={(e) => setAdminPassword(e.target.value)}
                  placeholder="Password (optional)"
                  className="w-full bg-transparent pl-7 pr-9 py-2.5 text-sm text-white placeholder:text-slate-500 focus:outline-none"
                />
                <button
                  type="button"
                  onClick={() => setShowAdminPassword((s) => !s)}
                  aria-label={showAdminPassword ? 'Hide password' : 'Show password'}
                  className="absolute right-0 top-1/2 -translate-y-1/2 p-1.5 text-slate-400 hover:text-white cursor-pointer"
                >
                  {showAdminPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>

              <div className="flex items-center justify-between gap-4 pt-2">
                {!isBootstrap ? (
                  <button
                    type="button"
                    onClick={() => {
                      setResetEmail(adminEmail);
                      setResetError(null);
                      setResetSuccess(null);
                      setResetModalMode('forgot');
                    }}
                    className="text-xs font-bold text-gold-3d hover:brightness-110 transition-all cursor-pointer"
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
                  className="betlink-gold-btn rounded-full px-7 py-2.5 text-xs font-extrabold tracking-widest inline-flex items-center gap-2 cursor-pointer disabled:opacity-60"
                >
                  <span>{adminSubmitting ? 'SIGNING IN...' : 'LOGIN'}</span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>
              </div>
            </form>

            <div className="mt-8 pt-4 border-t border-slate-800/90 flex flex-wrap items-center justify-between gap-3 text-xs text-slate-400">
              <button
                type="button"
                onClick={() => {
                  setResetEmail(adminEmail);
                  setResetError(null);
                  setResetSuccess(null);
                  setResetModalMode('verify');
                }}
                className="hover:text-slate-200 transition-colors cursor-pointer"
              >
                Have a reset token? <span className="text-slate-200">Verify email token</span>
              </button>
              <button
                type="button"
                onClick={() => setPrivacyModalOpen(true)}
                className="inline-flex items-center gap-1.5 hover:text-slate-200 transition-colors cursor-pointer"
              >
                <FileText className="w-3.5 h-3.5 text-slate-400" />
                <span>Privacy, POPIA &amp; Terms</span>
              </button>
            </div>
          </div>

          <div className="pt-8 text-center">
            <div className="inline-flex items-center gap-2 text-xs text-slate-500">
              <ShieldCheck className="w-4 h-4 text-sky-400/80 shrink-0" />
              <span>Server-verified sessions · Role-isolated SAdmin &amp; Admin portals</span>
            </div>
          </div>
        </div>
      </div>

      {resetModalMode && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-xs">
          <div className="w-full max-w-md betlink-card rounded-2xl p-6 space-y-4">
            <div className="flex items-start justify-between gap-3 border-b border-slate-800 pb-3">
              <div className="flex items-center gap-2">
                <KeyRound className="w-5 h-5 text-amber-400" />
                <h3 className="font-display text-lg font-bold text-white">
                  {resetModalMode === 'forgot'
                    ? 'Request Password Reset'
                    : 'Verify Email Reset Token'}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setResetModalMode(null)}
                aria-label="Close password reset dialog"
                className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 cursor-pointer"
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

              <div className="flex items-center justify-between gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => {
                    setResetError(null);
                    setResetSuccess(null);
                    setResetModalMode(resetModalMode === 'forgot' ? 'verify' : 'forgot');
                  }}
                  className="text-xs font-semibold text-sky-300 hover:text-sky-200 cursor-pointer"
                >
                  {resetModalMode === 'forgot'
                    ? 'Already have a token?'
                    : 'Request a new reset'}
                </button>
                <button
                  type="submit"
                  disabled={resetBusy}
                  className="betlink-gold-btn px-4 py-2 rounded-lg text-xs font-bold cursor-pointer disabled:opacity-60"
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
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-xs">
          <div className="w-full max-w-lg betlink-card rounded-2xl p-6 space-y-4">
            <div className="flex items-start justify-between gap-3 border-b border-slate-800 pb-3">
              <div>
                <p className="text-xs font-mono-tabular text-sky-300">COMPLIANCE NOTICE</p>
                <h3 className="font-display text-lg font-bold text-white">
                  Privacy, POPIA &amp; Promotional Draw Terms
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setPrivacyModalOpen(false)}
                aria-label="Close privacy dialog"
                className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 cursor-pointer"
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
                className="px-4 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs font-semibold text-white cursor-pointer"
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
