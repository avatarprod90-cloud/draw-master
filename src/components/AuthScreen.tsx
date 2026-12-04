import {
  useCallback,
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
  Calendar,
  ChevronLeft,
  ChevronRight,
  CircleCheck,
  Eye,
  EyeOff,
  FileText,
  KeyRound,
  Lock,
  Pause,
  Play,
  ReceiptText,
  Search,
  ShieldCheck,
  Ticket,
  Trophy,
  User,
  X,
} from 'lucide-react';
import type {
  AuthStatus,
  AuthUser,
  Draw,
  DrawStatus,
  PublicEntryVerifyResult,
  PublicWinnerResult,
} from '../types.ts';
import {
  ApiError,
  STATUS_BADGES,
  api,
  formatDate,
  formatDateTime,
  formatDrawDateDisplay,
  setAuthToken,
} from '../lib/api.ts';
import { BrandLogo } from './BrandLogo.tsx';
import { SmartPoster } from './SmartPoster.tsx';

interface AuthScreenProps {
  authStatus: AuthStatus;
  onAuthenticated: (user: AuthUser) => void;
  onRefreshStatus: () => Promise<void> | void;
}

type AdminPortalTab = 'sadmin' | 'admin';

export function AuthScreen({ authStatus, onAuthenticated, onRefreshStatus }: AuthScreenProps) {
  // Sliding portal state: false = Punters/Customers Landing (Screenshot 1), true = SAdmin/Admin (Screenshot 2)
  const [adminSlideOpen, setAdminSlideOpen] = useState(false);
  const [adminPortalTab, setAdminPortalTab] = useState<AdminPortalTab>('admin');

  // Interactive left-to-right / right-to-left slide drag gesture tracking
  const dragStartRef = useRef<{ x: number; y: number; fromOpen: boolean } | null>(null);
  const [dragDeltaX, setDragDeltaX] = useState<number | null>(null);

  // Admin / SAdmin login & bootstrap form state
  const [adminEmail, setAdminEmail] = useState(authStatus.adminEmailHint || '');
  const [adminPassword, setAdminPassword] = useState('');
  const [showAdminPassword, setShowAdminPassword] = useState(false);
  const [bootstrapName, setBootstrapName] = useState('');
  const [bootstrapConfirm, setBootstrapConfirm] = useState('');
  const [adminError, setAdminError] = useState<string | null>(null);
  const [adminSubmitting, setAdminSubmitting] = useState(false);

  // Public draws & recent winners loaded from PostgreSQL
  const [publicDraws, setPublicDraws] = useState<Draw[]>([]);
  const [recentWinners, setRecentWinners] = useState<PublicWinnerResult[]>([]);
  const [loadingDraws, setLoadingDraws] = useState(true);
  const [drawFilter, setDrawFilter] = useState<'all' | DrawStatus>('all');
  const [drawSearch, setDrawSearch] = useState('');
  const [slideIndex, setSlideIndex] = useState(0);
  const [isPlaying, setIsPlaying] = useState(true);
  const [rulesModalDraw, setRulesModalDraw] = useState<Draw | null>(null);

  // Modals accessible from Landing & Login screens (Scan, Cash/Customer Auth, Forgot/Reset Token, Privacy/POPIA)
  const [scanModalOpen, setScanModalOpen] = useState(false);
  const [scanCode, setScanCode] = useState('');
  const [scanVerifying, setScanVerifying] = useState(false);
  const [scanError, setScanError] = useState<string | null>(null);
  const [scanResult, setScanResult] = useState<PublicEntryVerifyResult | null>(null);

  const [customerModalOpen, setCustomerModalOpen] = useState(false);
  const [customerMode, setCustomerMode] = useState<'signin' | 'register'>('signin');
  const [custFullName, setCustFullName] = useState('');
  const [custEmail, setCustEmail] = useState('');
  const [custPhone, setCustPhone] = useState('');
  const [custDob, setCustDob] = useState('');
  const [custIdNumber, setCustIdNumber] = useState('');
  const [custPassword, setCustPassword] = useState('');
  const [custConfirm, setCustConfirm] = useState('');
  const [custAcceptTerms, setCustAcceptTerms] = useState(false);
  const [custAcceptPrivacy, setCustAcceptPrivacy] = useState(false);
  const [custMarketing, setCustMarketing] = useState(false);
  const [custError, setCustError] = useState<string | null>(null);
  const [custSubmitting, setCustSubmitting] = useState(false);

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

  const loadPublicDraws = useCallback(async () => {
    setLoadingDraws(true);
    try {
      const data = await api.get<{ draws: Draw[]; recentWinners: PublicWinnerResult[] }>(
        '/api/public/draws'
      );
      setPublicDraws(data.draws || []);
      setRecentWinners(data.recentWinners || []);
    } catch {
      // keep existing draws if background refresh fails
    } finally {
      setLoadingDraws(false);
    }
  }, []);

  useEffect(() => {
    loadPublicDraws();
  }, [loadPublicDraws]);

  useEffect(() => {
    if (!isPlaying || publicDraws.length <= 1 || adminSlideOpen) return;
    const id = setInterval(() => {
      setSlideIndex((prev) => (prev + 1) % publicDraws.length);
    }, 6000);
    return () => clearInterval(id);
  }, [isPlaying, publicDraws.length, adminSlideOpen]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (rulesModalDraw) setRulesModalDraw(null);
        else if (scanModalOpen) setScanModalOpen(false);
        else if (customerModalOpen) setCustomerModalOpen(false);
        else if (resetModalMode) setResetModalMode(null);
        else if (privacyModalOpen) setPrivacyModalOpen(false);
        else if (adminSlideOpen) setAdminSlideOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    rulesModalDraw,
    scanModalOpen,
    customerModalOpen,
    resetModalMode,
    privacyModalOpen,
    adminSlideOpen,
  ]);

  function openAdminSlide(tab: AdminPortalTab) {
    setAdminPortalTab(tab);
    setAdminError(null);
    setAdminSlideOpen(true);
  }

  function handlePointerDown(e: ReactPointerEvent<HTMLDivElement>) {
    // Ignore drags starting inside interactive inputs/buttons unless on the left edge zone
    const target = e.target as HTMLElement | null;
    if (target && target.closest('input, textarea, select, button, a')) {
      return;
    }
    if (!adminSlideOpen && e.clientX > window.innerWidth * 0.45) {
      return;
    }
    dragStartRef.current = { x: e.clientX, y: e.clientY, fromOpen: adminSlideOpen };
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
    if (!dragStartRef.current.fromOpen) {
      setDragDeltaX(Math.max(0, dx));
    } else {
      setDragDeltaX(Math.min(0, dx));
    }
  }

  function handlePointerUp(e: ReactPointerEvent<HTMLDivElement>) {
    if (!dragStartRef.current) return;
    const dx = e.clientX - dragStartRef.current.x;
    const wasOpen = dragStartRef.current.fromOpen;
    dragStartRef.current = null;
    setDragDeltaX(null);

    if (!wasOpen && dx > 65) {
      setAdminError(null);
      setAdminSlideOpen(true);
    } else if (wasOpen && dx < -65) {
      setAdminSlideOpen(false);
    }
  }

  async function handleAdminSubmit(e: FormEvent) {
    e.preventDefault();
    setAdminError(null);

    if (isBootstrap && adminPassword !== bootstrapConfirm) {
      setAdminError('Passwords do not match.');
      return;
    }

    setAdminSubmitting(true);
    try {
      let result: { token: string; user: AuthUser };
      if (isBootstrap) {
        result = await api.post<{ token: string; user: AuthUser }>('/api/auth/bootstrap', {
          fullName: bootstrapName.trim(),
          email: adminEmail.trim(),
          password: adminPassword,
          role: adminPortalTab,
        });
      } else {
        result = await api.post<{ token: string; user: AuthUser }>('/api/auth/login', {
          email: adminEmail.trim(),
          password: adminPassword,
          portal: adminPortalTab,
        });
      }
      setAuthToken(result.token);
      await onRefreshStatus();
      onAuthenticated(result.user);
    } catch (err) {
      setAdminError(err instanceof ApiError ? err.message : 'Authentication failed');
    } finally {
      setAdminSubmitting(false);
    }
  }

  async function handleCustomerSubmit(e: FormEvent) {
    e.preventDefault();
    setCustError(null);

    if (customerMode === 'register') {
      if (custPassword !== custConfirm) {
        setCustError('Passwords do not match.');
        return;
      }
      if (!custAcceptTerms || !custAcceptPrivacy) {
        setCustError('Please accept the Terms & Conditions and Privacy Policy.');
        return;
      }
    }

    setCustSubmitting(true);
    try {
      let result: { token: string; user: AuthUser };
      if (customerMode === 'register') {
        result = await api.post<{ token: string; user: AuthUser }>('/api/auth/register-customer', {
          fullName: custFullName.trim(),
          email: custEmail.trim(),
          phone: custPhone.trim(),
          dateOfBirth: custDob,
          idNumber: custIdNumber.trim() || undefined,
          password: custPassword,
          acceptTerms: custAcceptTerms,
          acceptPrivacy: custAcceptPrivacy,
          marketingConsent: custMarketing,
        });
      } else {
        result = await api.post<{ token: string; user: AuthUser }>('/api/auth/login', {
          email: custEmail.trim(),
          password: custPassword,
          portal: 'customer',
        });
      }
      setAuthToken(result.token);
      await onRefreshStatus();
      onAuthenticated(result.user);
    } catch (err) {
      setCustError(err instanceof ApiError ? err.message : 'Authentication failed');
    } finally {
      setCustSubmitting(false);
    }
  }

  async function handleVerifyEntry(e: FormEvent) {
    e.preventDefault();
    setScanError(null);
    setScanResult(null);
    setScanVerifying(true);
    try {
      const res = await api.post<PublicEntryVerifyResult>('/api/public/verify-entry', {
        code: scanCode.trim(),
      });
      setScanResult(res);
    } catch (err) {
      setScanError(err instanceof ApiError ? err.message : 'Verification failed');
    } finally {
      setScanVerifying(false);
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

  const filteredDraws = publicDraws.filter((d) => {
    if (drawFilter !== 'all' && d.status !== drawFilter) return false;
    if (drawSearch.trim()) {
      const q = drawSearch.trim().toLowerCase();
      return (
        d.title.toLowerCase().includes(q) ||
        d.campaignCode.toLowerCase().includes(q) ||
        d.drawType.toLowerCase().includes(q) ||
        d.description.toLowerCase().includes(q)
      );
    }
    return true;
  });

  const safeSlideIndex = publicDraws.length > 0 ? slideIndex % publicDraws.length : 0;
  const activeSlide = publicDraws[safeSlideIndex] ?? null;

  // Compute live drag transform for the left-to-right SAdmin/Admin slide panel
  const slideTransformStyle =
    dragDeltaX !== null
      ? {
          transform: adminSlideOpen
            ? `translateX(${Math.min(0, dragDeltaX)}px)`
            : `translateX(calc(-100% + ${Math.max(0, dragDeltaX)}px))`,
          transition: 'none',
        }
      : undefined;

  return (
    <div
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
      className="min-h-screen betlink-canvas relative overflow-x-hidden select-none sm:select-auto"
    >
      {/* ==================== LEFT ANGLED EDGE RAIL (Triggers left-to-right slide to SAdmin / Admin) ==================== */}
      <aside
        aria-label="SAdmin and Admin portal selector"
        className="fixed left-0 top-0 bottom-0 z-30 hidden md:flex flex-col justify-center items-start pointer-events-none"
      >
        <div
          className="pointer-events-auto relative flex flex-col justify-center gap-4 py-8 pl-2.5 pr-4 border-r border-sky-400/20 shadow-2xl"
          style={{
            background:
              'linear-gradient(155deg, rgba(16,52,138,0.92) 0%, rgba(8,22,60,0.96) 60%, rgba(4,10,28,0.98) 100%)',
            clipPath: 'polygon(0 0, 100% 6%, 100% 94%, 0 100%)',
          }}
        >
          <button
            type="button"
            onClick={() => openAdminSlide('sadmin')}
            className="group flex items-center gap-2 text-[11px] font-display font-bold tracking-[0.22em] text-slate-200 hover:text-amber-300 transition-colors cursor-pointer py-1.5"
          >
            <ChevronRight className="w-3.5 h-3.5 text-sky-300 group-hover:translate-x-0.5 transition-transform" />
            <span>SADMIN</span>
          </button>
          <button
            type="button"
            onClick={() => openAdminSlide('admin')}
            className="group flex items-center gap-2 text-[11px] font-display font-bold tracking-[0.22em] text-slate-200 hover:text-amber-300 transition-colors cursor-pointer py-1.5"
          >
            <ChevronRight className="w-3.5 h-3.5 text-amber-400 group-hover:translate-x-0.5 transition-transform" />
            <span>ADMIN</span>
          </button>
        </div>
      </aside>

      {/* ==================== SCREEN 1: PUNTERS / CUSTOMERS LANDING PAGE + ALL DRAWS ==================== */}
      <div className="min-h-screen flex flex-col md:pl-20">
        {/* Mobile top selector strip for SAdmin / Admin */}
        <div className="md:hidden flex items-center justify-between gap-2 px-4 pt-3">
          <div className="inline-flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => openAdminSlide('sadmin')}
              className="px-3 py-1.5 rounded-lg bg-blue-950/90 border border-sky-400/30 text-[11px] font-display font-bold tracking-widest text-slate-100 cursor-pointer"
            >
              SADMIN
            </button>
            <button
              type="button"
              onClick={() => openAdminSlide('admin')}
              className="px-3 py-1.5 rounded-lg bg-blue-950/90 betlink-gold-ring text-[11px] font-display font-bold tracking-widest text-amber-200 cursor-pointer"
            >
              ADMIN
            </button>
          </div>
          <button
            type="button"
            onClick={() => {
              setCustomerMode('signin');
              setCustError(null);
              setCustomerModalOpen(true);
            }}
            className="px-3 py-1.5 rounded-lg bg-slate-900 border border-slate-700 text-xs font-semibold text-sky-300 cursor-pointer"
          >
            Punter Sign In
          </button>
        </div>

        {/* Desktop top-right customer sign in affordance */}
        <div className="hidden md:flex justify-between items-center max-w-6xl w-full mx-auto px-6 pt-5">
          <button
            type="button"
            onClick={() => openAdminSlide('admin')}
            className="inline-flex items-center gap-1.5 text-xs text-slate-400 hover:text-sky-300 transition-colors cursor-pointer"
          >
            <ChevronRight className="w-3.5 h-3.5 text-sky-400" />
            <span>Slide right from the left edge for SAdmin / Admin</span>
          </button>
          <div className="flex items-center gap-2.5">
            <button
              type="button"
              onClick={() => {
                setCustomerMode('signin');
                setCustError(null);
                setCustomerModalOpen(true);
              }}
              className="px-3.5 py-1.5 rounded-lg bg-slate-900/90 hover:bg-slate-800 border border-slate-700 text-xs font-semibold text-slate-200 cursor-pointer"
            >
              Customer Sign In
            </button>
            <button
              type="button"
              onClick={() => {
                setCustomerMode('register');
                setCustError(null);
                setCustomerModalOpen(true);
              }}
              className="betlink-gold-btn px-3.5 py-1.5 rounded-lg text-xs font-bold cursor-pointer"
            >
              Register (18+)
            </button>
          </div>
        </div>

        {/* Hero Centerpiece matching Screenshot 2026-12-01 161240.png */}
        <section className="max-w-3xl w-full mx-auto px-4 sm:px-6 pt-8 pb-8 flex flex-col items-center text-center">
          <BrandLogo size="lg" subtitle="PROMOTIONAL DRAW PLATFORM" />

          <p className="mt-4 text-sm text-slate-400">
            Choose Scan or Cash below, or select SAdmin / Admin on the left
          </p>

          {/* Two 3D metallic gold-framed dark square cards: Scan & Cash */}
          <div className="mt-7 grid grid-cols-2 gap-5 sm:gap-7">
            <button
              type="button"
              onClick={() => {
                setScanError(null);
                setScanResult(null);
                setScanModalOpen(true);
              }}
              className="group flex flex-col items-center gap-3 cursor-pointer focus:outline-none"
            >
              <div className="w-36 h-36 sm:w-44 sm:h-44 rounded-3xl betlink-gold-frame p-[3px] group-hover:-translate-y-0.5 transition-transform duration-200">
                <div className="w-full h-full rounded-[21px] bg-[#020612] p-1.5">
                  <div className="w-full h-full rounded-[15px] betlink-gold-ring flex items-center justify-center bg-gradient-to-b from-[#07112a] to-[#02050d] group-hover:from-[#0b1b42] transition-colors">
                    <ReceiptText className="w-11 h-11 sm:w-12 sm:h-12 text-[#fff5cc] stroke-[1.75] drop-shadow-[0_2px_6px_rgba(246,202,69,0.45)]" />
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
                setCustomerMode('signin');
                setCustError(null);
                setCustomerModalOpen(true);
              }}
              className="group flex flex-col items-center gap-3 cursor-pointer focus:outline-none"
            >
              <div className="w-36 h-36 sm:w-44 sm:h-44 rounded-3xl betlink-gold-frame p-[3px] group-hover:-translate-y-0.5 transition-transform duration-200">
                <div className="w-full h-full rounded-[21px] bg-[#020612] p-1.5">
                  <div className="w-full h-full rounded-[15px] betlink-gold-ring flex items-center justify-center bg-gradient-to-b from-[#07112a] to-[#02050d] group-hover:from-[#0b1b42] transition-colors">
                    <Banknote className="w-11 h-11 sm:w-12 sm:h-12 text-[#fff5cc] stroke-[1.75] drop-shadow-[0_2px_6px_rgba(246,202,69,0.45)]" />
                  </div>
                </div>
              </div>
              <span className="font-display text-sm sm:text-base font-extrabold tracking-wide text-gold-3d group-hover:brightness-110 transition-all">
                Cash
              </span>
            </button>
          </div>

          <div className="w-full max-w-md border-t border-slate-800/90 mt-8 pt-4 flex flex-wrap items-center justify-between gap-3 text-xs text-slate-400">
            <button
              type="button"
              onClick={() => {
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
        </section>

        {/* ==================== ALL PROMOTIONAL DRAWS FOR PUNTERS / CUSTOMERS ==================== */}
        <section className="max-w-6xl w-full mx-auto px-4 sm:px-6 pb-12 space-y-6 flex-1">
          {/* Featured Slideshow of All Draws */}
          {activeSlide && (
            <div className="betlink-card betlink-gold-ring rounded-2xl overflow-hidden relative min-h-[260px] p-5 sm:p-6 flex flex-col justify-between">
              {activeSlide.posterUrl && (
                <SmartPoster
                  key={`pub-slide-${activeSlide.id}`}
                  src={activeSlide.posterUrl}
                  alt={activeSlide.title}
                  variant="showcase"
                />
              )}

              <div className="relative z-10 flex flex-col justify-between gap-4">
                <div className="flex items-center justify-between gap-3 flex-wrap">
                  <div className="flex items-center gap-2.5">
                    <Trophy className="w-4 h-4 text-[#f6ca45] drop-shadow-[0_0_6px_rgba(234,179,8,0.5)]" />
                    <span className="font-display text-xs font-extrabold tracking-[0.2em] text-gold-3d">
                      PROMOTIONAL DRAWS SHOWCASE
                    </span>
                  </div>
                  <div className="flex items-center gap-2">
                    <span className="px-2.5 py-1 rounded-md bg-slate-950/85 border border-slate-700/80 text-[11px] font-mono-tabular text-slate-200">
                      Draw {safeSlideIndex + 1} / {publicDraws.length}
                    </span>
                    {publicDraws.length > 1 && (
                      <div className="inline-flex items-center gap-1 rounded-lg bg-slate-950/85 border border-slate-700/80 p-0.5">
                        <button
                          type="button"
                          onClick={() =>
                            setSlideIndex(
                              (prev) => (prev - 1 + publicDraws.length) % publicDraws.length
                            )
                          }
                          aria-label="Previous promotion slide"
                          className="p-1.5 rounded text-slate-300 hover:text-white hover:bg-slate-800 cursor-pointer"
                        >
                          <ChevronLeft className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => setIsPlaying((p) => !p)}
                          aria-label={isPlaying ? 'Pause slideshow' : 'Play slideshow'}
                          className="p-1.5 rounded text-amber-300 hover:bg-slate-800 cursor-pointer"
                        >
                          {isPlaying ? (
                            <Pause className="w-3.5 h-3.5" />
                          ) : (
                            <Play className="w-3.5 h-3.5" />
                          )}
                        </button>
                        <button
                          type="button"
                          onClick={() => setSlideIndex((prev) => (prev + 1) % publicDraws.length)}
                          aria-label="Next promotion slide"
                          className="p-1.5 rounded text-slate-300 hover:text-white hover:bg-slate-800 cursor-pointer"
                        >
                          <ChevronRight className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    )}
                  </div>
                </div>

                <div className={activeSlide.posterUrl ? 'sm:max-w-[54%]' : ''}>
                  <div className="flex items-center gap-2 flex-wrap text-xs">
                    <span
                      className={`px-2 py-0.5 rounded font-semibold ${
                        STATUS_BADGES[activeSlide.status].className
                      }`}
                    >
                      {STATUS_BADGES[activeSlide.status].label}
                    </span>
                    <span className="font-mono-tabular text-sky-300">
                      {activeSlide.campaignCode}
                    </span>
                    <span className="text-slate-400">·</span>
                    <span className="text-slate-300">
                      {activeSlide.drawType} · {activeSlide.cycleMonths}-Month Cycle
                    </span>
                  </div>
                  <h2 className="font-display text-2xl sm:text-3xl font-extrabold text-white mt-2">
                    {activeSlide.title}
                  </h2>
                  <p className="text-sm text-slate-200 mt-1.5 line-clamp-2">
                    {activeSlide.description}
                  </p>
                  <div className="mt-3 flex flex-wrap items-center gap-2 text-xs">
                    <span className="px-2.5 py-1 rounded bg-slate-950/85 border border-slate-700/80 text-amber-300 font-mono-tabular font-semibold">
                      {formatDrawDateDisplay(
                        activeSlide.drawDate,
                        activeSlide.drawScheduleMode,
                        activeSlide.drawWeekdays
                      )}
                    </span>
                    {activeSlide.prizes[0] && (
                      <span className="px-2.5 py-1 rounded bg-amber-400/15 border border-amber-400/35 text-amber-200 font-semibold">
                        {activeSlide.prizes[0].valueDisplay}
                      </span>
                    )}
                  </div>
                </div>

                <div className="flex items-center justify-between gap-3 pt-2 border-t border-slate-800/70 flex-wrap">
                  <div className="flex items-center gap-1.5 flex-wrap">
                    {publicDraws.map((item, idx) => (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => setSlideIndex(idx)}
                        aria-label={`Select ${item.title}`}
                        className={`h-2 rounded-full transition-all cursor-pointer ${
                          idx === safeSlideIndex
                            ? 'w-7 betlink-gold-dot'
                            : 'w-2.5 bg-slate-600 hover:bg-slate-400'
                        }`}
                      />
                    ))}
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setRulesModalDraw(activeSlide)}
                      className="px-3 py-1.5 rounded-lg bg-slate-950/85 hover:bg-slate-800 border border-slate-700 text-xs font-semibold text-sky-300 cursor-pointer"
                    >
                      Official Rules
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setCustomerMode('signin');
                        setCustError(null);
                        setCustomerModalOpen(true);
                      }}
                      className="betlink-gold-btn px-3.5 py-1.5 rounded-lg text-xs font-bold cursor-pointer"
                    >
                      {activeSlide.status === 'active' ? 'Sign In to Enter' : 'Punter Portal'}
                    </button>
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* Filter Bar + Complete Cards Grid of All Draws */}
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-1">
            <div>
              <h2 className="font-display text-lg sm:text-xl font-bold text-white">
                All Promotional Draws ({publicDraws.length})
              </h2>
              <p className="text-xs text-slate-400">
                Browse live, upcoming, and proposed Betlink draws, schedules, prize pools, and official rules
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <div className="inline-flex flex-wrap items-center gap-1 p-1 rounded-xl bg-slate-950/80 border border-slate-800">
                {(
                  [
                    { id: 'all', label: 'All' },
                    { id: 'active', label: 'Active' },
                    { id: 'upcoming', label: 'Upcoming' },
                    { id: 'draft', label: 'Draft' },
                    { id: 'completed', label: 'Completed' },
                  ] as const
                ).map((tab) => {
                  const cnt =
                    tab.id === 'all'
                      ? publicDraws.length
                      : publicDraws.filter((d) => d.status === tab.id).length;
                  return (
                    <button
                      key={tab.id}
                      type="button"
                      onClick={() => setDrawFilter(tab.id)}
                      className={`px-2.5 py-1 rounded-lg text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                        drawFilter === tab.id
                          ? 'bg-sky-600 text-white'
                          : 'text-slate-400 hover:text-white'
                      }`}
                    >
                      {tab.label}
                      {cnt > 0 ? ` (${cnt})` : ''}
                    </button>
                  );
                })}
              </div>

              <div className="relative w-full sm:w-52">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="search"
                  value={drawSearch}
                  onChange={(e) => setDrawSearch(e.target.value)}
                  placeholder="Search draws..."
                  className="w-full rounded-lg bg-slate-950/85 border border-slate-800 pl-8 pr-3 py-1.5 text-xs text-white placeholder:text-slate-500 focus:outline-none focus:border-sky-400"
                />
              </div>
            </div>
          </div>

          {loadingDraws && publicDraws.length === 0 ? (
            <div className="betlink-card rounded-2xl p-8 text-center text-sm text-slate-400">
              Loading promotional draws from PostgreSQL...
            </div>
          ) : filteredDraws.length === 0 ? (
            <div className="betlink-card rounded-2xl p-8 text-center text-sm text-slate-400">
              No promotional draws match your current filter.
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5">
              {filteredDraws.map((draw) => {
                const badge = STATUS_BADGES[draw.status];
                const topPrize = draw.prizes?.[0];
                const scheduleText = formatDrawDateDisplay(
                  draw.drawDate,
                  draw.drawScheduleMode,
                  draw.drawWeekdays
                );
                return (
                  <article
                    key={draw.id}
                    className={`betlink-card rounded-2xl overflow-hidden flex flex-col ${
                      draw.status === 'active' ? 'betlink-gold-ring' : ''
                    }`}
                  >
                    <div className="relative bg-slate-950 border-b border-slate-800/80">
                      <SmartPoster
                        src={draw.posterUrl}
                        alt={draw.title}
                        title={draw.title}
                        subtitle={draw.drawType}
                        badgeText={draw.campaignCode}
                        variant="card"
                      />
                      <div className="absolute top-3 left-3 right-3 z-30 flex items-center justify-between gap-2">
                        <span
                          className={`px-2.5 py-0.5 rounded text-[11px] font-semibold ${badge.className}`}
                        >
                          {badge.label}
                        </span>
                        <span className="px-2 py-0.5 rounded bg-slate-950/90 border border-slate-700/80 text-[11px] font-mono-tabular font-semibold text-sky-300">
                          {draw.campaignCode}
                        </span>
                      </div>
                    </div>

                    <div className="p-4 sm:p-5 flex-1 flex flex-col justify-between gap-3.5">
                      <div className="space-y-2">
                        <div className="flex items-center justify-between gap-2 text-[11px]">
                          <span className="font-semibold text-sky-300">{draw.drawType}</span>
                          <span className="font-mono-tabular text-slate-400">
                            {draw.cycleMonths}-Month Cycle
                          </span>
                        </div>
                        <h3 className="font-display text-lg font-bold text-white truncate">
                          {draw.title}
                        </h3>
                        <p className="text-xs text-slate-300 line-clamp-2 leading-relaxed">
                          {draw.description}
                        </p>
                      </div>

                      <div className="space-y-2.5">
                        <div className="rounded-xl bg-slate-950/75 border border-slate-800/80 p-3 space-y-1.5 text-xs">
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-slate-400">Selected Day</span>
                            <span className="font-mono-tabular font-semibold text-amber-300 text-right truncate">
                              {scheduleText}
                            </span>
                          </div>
                          <div className="flex items-start justify-between gap-2">
                            <span className="text-slate-400 shrink-0">Prize Pool</span>
                            <span className="text-slate-200 text-right line-clamp-1">
                              {topPrize?.description || topPrize?.valueDisplay || 'To be confirmed'}
                            </span>
                          </div>
                        </div>

                        <div className="flex items-center justify-between gap-2 pt-1">
                          <button
                            type="button"
                            onClick={() => setRulesModalDraw(draw)}
                            className="inline-flex items-center gap-1.5 text-xs font-semibold text-sky-300 hover:text-sky-200 cursor-pointer"
                          >
                            <FileText className="w-3.5 h-3.5" />
                            <span>Official Rules</span>
                          </button>

                          <button
                            type="button"
                            onClick={() => {
                              setCustomerMode('signin');
                              setCustError(null);
                              setCustomerModalOpen(true);
                            }}
                            className={`px-3 py-1.5 rounded-lg text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer ${
                              draw.status === 'active'
                                ? 'betlink-gold-btn'
                                : 'bg-slate-900 hover:bg-slate-800 border border-slate-700 text-slate-200'
                            }`}
                          >
                            <Ticket className="w-3.5 h-3.5" />
                            <span>
                              {draw.status === 'active'
                                ? 'Enter Draw'
                                : draw.status === 'draft'
                                  ? 'Coming Soon'
                                  : 'Check Entry'}
                            </span>
                          </button>
                        </div>
                      </div>
                    </div>
                  </article>
                );
              })}
            </div>
          )}

          {recentWinners.length > 0 && (
            <div className="betlink-card rounded-2xl overflow-hidden">
              <div className="px-5 py-3.5 border-b border-slate-800 flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <Trophy className="w-4 h-4 text-amber-400" />
                  <h3 className="font-display text-sm font-bold text-white">
                    Recent Approved Draw Winners
                  </h3>
                </div>
                <span className="text-xs font-mono-tabular text-slate-400">
                  {recentWinners.length} verified
                </span>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="bg-slate-950/60 text-slate-400 border-b border-slate-800">
                    <tr>
                      <th className="px-4 py-2.5">Campaign</th>
                      <th className="px-4 py-2.5">Winner</th>
                      <th className="px-4 py-2.5">Prize</th>
                      <th className="px-4 py-2.5">Finalized</th>
                      <th className="px-4 py-2.5">Receipt</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-800/70">
                    {recentWinners.map((w) => (
                      <tr key={w.id}>
                        <td className="px-4 py-2.5">
                          <span className="font-semibold text-white">{w.drawTitle}</span>{' '}
                          <span className="font-mono-tabular text-slate-400">({w.campaignCode})</span>
                        </td>
                        <td className="px-4 py-2.5 text-slate-200">
                          {w.winnerDisplay}{' '}
                          <span className="font-mono-tabular text-slate-400">({w.entrantRef})</span>
                        </td>
                        <td className="px-4 py-2.5 font-mono-tabular text-amber-300 font-semibold">
                          {w.prizeValue}
                        </td>
                        <td className="px-4 py-2.5 font-mono-tabular text-slate-300">
                          {formatDate(w.finalizedAt)}
                        </td>
                        <td className="px-4 py-2.5 font-mono-tabular text-sky-300">
                          {w.auditReceiptHash.slice(0, 12)}…
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </section>

        <footer className="pb-6 pt-2 px-4 text-center">
          <div className="inline-flex items-center gap-2 text-xs text-slate-500">
            <ShieldCheck className="w-4 h-4 text-sky-400/80 shrink-0" />
            <span>Server-verified sessions · Role-isolated SAdmin &amp; Admin portals</span>
          </div>
        </footer>
      </div>

      {/* ==================== SCREEN 2: SLIDING SADMIN / ADMIN PORTAL (Screenshot 2026-12-01 160204.png) ==================== */}
      <div
        role="dialog"
        aria-modal={adminSlideOpen}
        aria-hidden={!adminSlideOpen}
        aria-label="SAdmin and Admin Sign In Portal"
        style={slideTransformStyle}
        className={`fixed inset-0 z-40 bg-[#040914] flex flex-col md:flex-row transition-transform duration-300 ease-out ${
          adminSlideOpen ? 'translate-x-0' : '-translate-x-full'
        }`}
      >
        {/* Left Angled Geometric Blue Panel */}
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
            <line x1="210" y1="445" x2="600" y2="275" stroke="#f6ca45" strokeOpacity="0.65" strokeWidth="1.5" />
          </svg>

          {/* Back to Punters / Customers Landing button */}
          <div className="relative z-10 p-4 sm:p-6">
            <button
              type="button"
              onClick={() => setAdminSlideOpen(false)}
              className="inline-flex items-center gap-2 px-3 py-1.5 rounded-lg bg-[#040914]/65 hover:bg-[#040914]/90 border border-sky-300/25 text-xs font-semibold text-slate-200 transition-colors cursor-pointer"
            >
              <ArrowLeft className="w-3.5 h-3.5 text-sky-300" />
              <span>Punters / Customers</span>
            </button>
          </div>

          {/* Right-aligned SADMIN / ADMIN selector buttons matching Screenshot 2 */}
          <div className="relative z-10 flex md:flex-col items-end justify-end gap-5 md:gap-7 px-6 pb-6 md:px-10 md:pb-0 md:h-[calc(100%-140px)] md:justify-center">
            <button
              type="button"
              onClick={() => {
                setAdminPortalTab('sadmin');
                setAdminError(null);
              }}
              className={`inline-flex items-center gap-2.5 font-display text-xs sm:text-sm font-bold tracking-[0.22em] transition-colors cursor-pointer ${
                adminPortalTab === 'sadmin'
                  ? 'text-white'
                  : 'text-slate-300/80 hover:text-white'
              }`}
            >
              {adminPortalTab === 'sadmin' && (
                <span className="w-2.5 h-2.5 rounded-full betlink-gold-dot" />
              )}
              <span>SADMIN</span>
            </button>

            <button
              type="button"
              onClick={() => {
                setAdminPortalTab('admin');
                setAdminError(null);
              }}
              className={`inline-flex items-center gap-2.5 font-display text-xs sm:text-sm font-bold tracking-[0.22em] transition-colors cursor-pointer ${
                adminPortalTab === 'admin'
                  ? 'text-white'
                  : 'text-slate-300/80 hover:text-white'
              }`}
            >
              {adminPortalTab === 'admin' && (
                <span className="w-2.5 h-2.5 rounded-full betlink-gold-dot" />
              )}
              <span>ADMIN</span>
            </button>
          </div>
        </div>

        {/* Right Dark Login Form Canvas */}
        <div className="flex-1 bg-[#040914] flex flex-col justify-between p-6 sm:p-10 lg:p-14 overflow-y-auto">
          <div className="hidden md:block" />

          <div className="w-full max-w-md mx-auto">
            <div className="flex flex-col items-center text-center mb-8">
              <BrandLogo
                size="md"
                subtitle={adminPortalTab === 'sadmin' ? 'SADMIN PLATFORM' : 'ADMIN PLATFORM'}
              />
              <p className="text-xs text-slate-400 mt-3">
                {isBootstrap
                  ? `Claim the initial ${adminPortalTab === 'sadmin' ? 'Super Administrator' : 'Administrator'} account for DRAWMASTER`
                  : adminPortalTab === 'sadmin'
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
              {isBootstrap && (
                <div className="relative border-b border-slate-800 focus-within:border-sky-400 transition-colors">
                  <User className="w-4 h-4 text-slate-500 absolute left-0 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    required
                    value={bootstrapName}
                    onChange={(e) => setBootstrapName(e.target.value)}
                    placeholder={
                      adminPortalTab === 'sadmin'
                        ? 'Super Administrator Full Name'
                        : 'Administrator Full Name'
                    }
                    className="w-full bg-transparent pl-7 pr-2 py-2.5 text-sm text-white placeholder:text-slate-500 focus:outline-none"
                  />
                </div>
              )}

              <div className="relative border-b border-slate-800 focus-within:border-sky-400 transition-colors">
                <User className="w-4 h-4 text-slate-500 absolute left-0 top-1/2 -translate-y-1/2" />
                <input
                  type="email"
                  required
                  value={adminEmail}
                  onChange={(e) => setAdminEmail(e.target.value)}
                  placeholder="Email Address"
                  className="w-full bg-transparent pl-7 pr-2 py-2.5 text-sm text-white placeholder:text-slate-500 focus:outline-none"
                />
              </div>

              <div className="relative border-b border-slate-800 focus-within:border-sky-400 transition-colors">
                <Lock className="w-4 h-4 text-slate-500 absolute left-0 top-1/2 -translate-y-1/2" />
                <input
                  type={showAdminPassword ? 'text' : 'password'}
                  required
                  minLength={isBootstrap ? 8 : 1}
                  value={adminPassword}
                  onChange={(e) => setAdminPassword(e.target.value)}
                  placeholder={isBootstrap ? 'Password (min 8 characters)' : 'Password'}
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

              {isBootstrap && (
                <div className="relative border-b border-slate-800 focus-within:border-sky-400 transition-colors">
                  <Lock className="w-4 h-4 text-slate-500 absolute left-0 top-1/2 -translate-y-1/2" />
                  <input
                    type="password"
                    required
                    minLength={8}
                    value={bootstrapConfirm}
                    onChange={(e) => setBootstrapConfirm(e.target.value)}
                    placeholder="Confirm Password"
                    className="w-full bg-transparent pl-7 pr-2 py-2.5 text-sm text-white placeholder:text-slate-500 focus:outline-none"
                  />
                </div>
              )}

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
                  <span className="text-[11px] text-slate-400">Initial DB Setup</span>
                )}

                <button
                  type="submit"
                  disabled={adminSubmitting}
                  className="betlink-gold-btn rounded-full px-7 py-2.5 text-xs font-extrabold tracking-widest inline-flex items-center gap-2 cursor-pointer disabled:opacity-60"
                >
                  <span>
                    {adminSubmitting
                      ? 'SIGNING IN...'
                      : isBootstrap
                        ? `CLAIM ${adminPortalTab.toUpperCase()}`
                        : 'LOGIN'}
                  </span>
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

      {/* ==================== MODAL: SCAN / VOUCHER & TICKET VERIFICATION ==================== */}
      {scanModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/75 backdrop-blur-xs">
          <div className="w-full max-w-md betlink-card rounded-2xl p-6 space-y-4">
            <div className="flex items-start justify-between gap-3 border-b border-slate-800 pb-3">
              <div>
                <p className="text-xs font-mono-tabular text-amber-300">SCAN &amp; VERIFY ENTRY</p>
                <h3 className="font-display text-lg font-bold text-white">
                  Verify Ticket or Voucher Code
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setScanModalOpen(false)}
                aria-label="Close verification dialog"
                className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleVerifyEntry} className="space-y-3">
              <div>
                <label htmlFor="scan-code-input" className="block text-xs text-slate-300 mb-1.5">
                  Voucher Code or Ticket Reference
                </label>
                <input
                  id="scan-code-input"
                  type="text"
                  required
                  value={scanCode}
                  onChange={(e) => setScanCode(e.target.value.toUpperCase())}
                  placeholder="e.g. DM-XXXX or TKT-XXXXXX"
                  className="w-full rounded-lg bg-slate-950/90 border border-slate-700 px-3.5 py-2.5 text-sm text-white font-mono-tabular placeholder:text-slate-500 focus:outline-none focus:border-amber-400"
                />
              </div>

              {scanError && (
                <div
                  role="alert"
                  className="rounded-lg bg-red-950/70 border border-red-500/40 px-3 py-2 text-xs text-red-200"
                >
                  {scanError}
                </div>
              )}

              {scanResult && (
                <div className="rounded-xl bg-slate-950/85 border border-emerald-500/40 p-3.5 space-y-2 text-xs">
                  <div className="flex items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-1.5 font-semibold text-emerald-300">
                      <CircleCheck className="w-4 h-4" />
                      <span>
                        {scanResult.kind === 'voucher' ? 'Voucher Found' : 'Ticket Found'} ·{' '}
                        {scanResult.code}
                      </span>
                    </span>
                    <span className="font-mono-tabular text-amber-300 font-bold">
                      {scanResult.ticketCount}{' '}
                      {scanResult.ticketCount === 1 ? 'ticket' : 'tickets'}
                    </span>
                  </div>
                  <p className="text-white font-semibold">
                    {scanResult.drawTitle}{' '}
                    <span className="font-mono-tabular text-sky-300">
                      ({scanResult.campaignCode})
                    </span>
                  </p>
                  <div className="grid grid-cols-2 gap-2 text-[11px] text-slate-300 pt-1">
                    <div>
                      <span className="text-slate-500 block">Holder</span>
                      <span>{scanResult.holderDisplay}</span>
                    </div>
                    <div>
                      <span className="text-slate-500 block">Status</span>
                      <span className="uppercase font-semibold text-sky-300">
                        {scanResult.status}
                      </span>
                    </div>
                    <div>
                      <span className="text-slate-500 block">Schedule</span>
                      <span>
                        {formatDrawDateDisplay(
                          scanResult.drawDate,
                          scanResult.drawScheduleMode,
                          scanResult.drawWeekdays
                        )}
                      </span>
                    </div>
                    {scanResult.verifiedAt && (
                      <div>
                        <span className="text-slate-500 block">Timestamp</span>
                        <span className="font-mono-tabular">{formatDateTime(scanResult.verifiedAt)}</span>
                      </div>
                    )}
                  </div>
                </div>
              )}

              <div className="flex items-center justify-between gap-3 pt-1">
                <button
                  type="button"
                  onClick={() => {
                    setScanModalOpen(false);
                    setCustomerMode('signin');
                    setCustomerModalOpen(true);
                  }}
                  className="text-xs font-semibold text-sky-300 hover:text-sky-200 cursor-pointer"
                >
                  Sign in as Customer →
                </button>
                <button
                  type="submit"
                  disabled={scanVerifying}
                  className="betlink-gold-btn px-4 py-2 rounded-lg text-xs font-bold cursor-pointer disabled:opacity-60"
                >
                  {scanVerifying ? 'Checking...' : 'Verify Code'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ==================== MODAL: CASH / PUNTER & CUSTOMER SIGN IN & 18+ SIGN UP ==================== */}
      {customerModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-xs overflow-y-auto">
          <div className="w-full max-w-md betlink-card rounded-2xl p-6 space-y-4 my-6">
            <div className="flex items-start justify-between gap-3 border-b border-slate-800 pb-3">
              <div>
                <p className="text-xs font-mono-tabular text-amber-300">PUNTERS / CUSTOMERS PORTAL</p>
                <h3 className="font-display text-lg font-bold text-white">
                  {customerMode === 'signin'
                    ? 'Customer Account Sign In'
                    : 'Register 18+ Customer Account'}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setCustomerModalOpen(false)}
                aria-label="Close customer dialog"
                className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="grid grid-cols-2 gap-1.5 p-1 rounded-xl bg-slate-950/80 border border-slate-800">
              <button
                type="button"
                onClick={() => {
                  setCustomerMode('signin');
                  setCustError(null);
                }}
                className={`py-2 px-3 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                  customerMode === 'signin' ? 'bg-sky-600 text-white' : 'text-slate-400 hover:text-white'
                }`}
              >
                Customer Sign In
              </button>
              <button
                type="button"
                onClick={() => {
                  setCustomerMode('register');
                  setCustError(null);
                }}
                className={`py-2 px-3 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                  customerMode === 'register'
                    ? 'bg-sky-600 text-white'
                    : 'text-slate-400 hover:text-white'
                }`}
              >
                Register (18+)
              </button>
            </div>

            {custError && (
              <div
                role="alert"
                className="rounded-lg bg-red-950/70 border border-red-500/40 px-3 py-2 text-xs text-red-200"
              >
                {custError}
              </div>
            )}

            <form onSubmit={handleCustomerSubmit} className="space-y-3">
              {customerMode === 'register' && (
                <div>
                  <label className="block text-xs text-slate-300 mb-1">Full Legal Name</label>
                  <input
                    type="text"
                    required
                    value={custFullName}
                    onChange={(e) => setCustFullName(e.target.value)}
                    placeholder="Your full name"
                    className="w-full rounded-lg bg-slate-950/80 border border-slate-700 px-3 py-2 text-sm text-white focus:outline-none focus:border-sky-400"
                  />
                </div>
              )}

              <div>
                <label className="block text-xs text-slate-300 mb-1">Email Address</label>
                <input
                  type="email"
                  required
                  value={custEmail}
                  onChange={(e) => setCustEmail(e.target.value)}
                  placeholder="you@domain.com"
                  className="w-full rounded-lg bg-slate-950/80 border border-slate-700 px-3 py-2 text-sm text-white focus:outline-none focus:border-sky-400"
                />
              </div>

              {customerMode === 'register' && (
                <>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-xs text-slate-300 mb-1">Mobile Number</label>
                      <input
                        type="tel"
                        required
                        value={custPhone}
                        onChange={(e) => setCustPhone(e.target.value)}
                        placeholder="+27 82 000 0000"
                        className="w-full rounded-lg bg-slate-950/80 border border-slate-700 px-3 py-2 text-sm text-white focus:outline-none focus:border-sky-400"
                      />
                    </div>
                    <div>
                      <label className="block text-xs text-slate-300 mb-1">Date of Birth (18+)</label>
                      <input
                        type="date"
                        required
                        value={custDob}
                        onChange={(e) => setCustDob(e.target.value)}
                        className="w-full rounded-lg bg-slate-950/80 border border-slate-700 px-3 py-2 text-sm text-white font-mono-tabular focus:outline-none focus:border-sky-400"
                      />
                    </div>
                  </div>
                  <div>
                    <label className="block text-xs text-slate-300 mb-1">
                      ID / Passport Number (Optional)
                    </label>
                    <input
                      type="text"
                      value={custIdNumber}
                      onChange={(e) => setCustIdNumber(e.target.value)}
                      placeholder="National ID or Passport"
                      className="w-full rounded-lg bg-slate-950/80 border border-slate-700 px-3 py-2 text-sm text-white font-mono-tabular focus:outline-none focus:border-sky-400"
                    />
                  </div>
                </>
              )}

              <div>
                <label className="block text-xs text-slate-300 mb-1">Password</label>
                <input
                  type="password"
                  required
                  minLength={customerMode === 'register' ? 8 : 1}
                  value={custPassword}
                  onChange={(e) => setCustPassword(e.target.value)}
                  placeholder={customerMode === 'register' ? 'Min 8 characters' : 'Enter password'}
                  className="w-full rounded-lg bg-slate-950/80 border border-slate-700 px-3 py-2 text-sm text-white focus:outline-none focus:border-sky-400"
                />
              </div>

              {customerMode === 'register' && (
                <>
                  <div>
                    <label className="block text-xs text-slate-300 mb-1">Confirm Password</label>
                    <input
                      type="password"
                      required
                      minLength={8}
                      value={custConfirm}
                      onChange={(e) => setCustConfirm(e.target.value)}
                      placeholder="Re-enter password"
                      className="w-full rounded-lg bg-slate-950/80 border border-slate-700 px-3 py-2 text-sm text-white focus:outline-none focus:border-sky-400"
                    />
                  </div>
                  <div className="space-y-2 rounded-xl bg-slate-950/70 border border-slate-800 p-3 text-xs text-slate-300">
                    <label className="flex items-start gap-2 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={custAcceptTerms}
                        onChange={(e) => setCustAcceptTerms(e.target.checked)}
                        className="mt-0.5 rounded border-slate-600 bg-slate-900"
                      />
                      <span>I confirm I am 18+ and accept the Promotional Draw Terms.</span>
                    </label>
                    <label className="flex items-start gap-2 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={custAcceptPrivacy}
                        onChange={(e) => setCustAcceptPrivacy(e.target.checked)}
                        className="mt-0.5 rounded border-slate-600 bg-slate-900"
                      />
                      <span>I accept the POPIA Privacy Policy for draw verification.</span>
                    </label>
                    <label className="flex items-start gap-2 cursor-pointer text-slate-400">
                      <input
                        type="checkbox"
                        checked={custMarketing}
                        onChange={(e) => setCustMarketing(e.target.checked)}
                        className="mt-0.5 rounded border-slate-600 bg-slate-900"
                      />
                      <span>Optional: Notify me when new draw cycles open.</span>
                    </label>
                  </div>
                </>
              )}

              <button
                type="submit"
                disabled={custSubmitting}
                className="w-full betlink-gold-btn py-2.5 px-4 rounded-lg text-xs font-bold cursor-pointer disabled:opacity-60"
              >
                {custSubmitting
                  ? 'Please wait...'
                  : customerMode === 'register'
                    ? 'Create Customer Account'
                    : 'Sign In to Customer Portal'}
              </button>
            </form>
          </div>
        </div>
      )}

      {/* ==================== MODAL: OFFICIAL RULES ==================== */}
      {rulesModalDraw && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/75 backdrop-blur-xs">
          <div className="w-full max-w-lg betlink-card rounded-2xl p-6 space-y-4">
            <div className="flex items-start justify-between gap-4 border-b border-slate-800 pb-3">
              <div>
                <p className="text-xs font-mono-tabular text-sky-300">
                  {rulesModalDraw.campaignCode} · {rulesModalDraw.drawType}
                </p>
                <h3 className="font-display text-lg font-bold text-white">
                  {rulesModalDraw.title} · Official Rules
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setRulesModalDraw(null)}
                aria-label="Close rules dialog"
                className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="text-xs text-slate-300 flex items-center gap-3 flex-wrap">
              <span className="inline-flex items-center gap-1.5 text-amber-300 font-semibold">
                <Calendar className="w-3.5 h-3.5" />
                {formatDrawDateDisplay(
                  rulesModalDraw.drawDate,
                  rulesModalDraw.drawScheduleMode,
                  rulesModalDraw.drawWeekdays
                )}
              </span>
              <span>·</span>
              <span>{rulesModalDraw.cycleMonths}-Month Cycle</span>
            </div>
            <div className="max-h-64 overflow-y-auto text-sm text-slate-200 whitespace-pre-wrap leading-relaxed bg-slate-950/60 border border-slate-800 rounded-xl p-4">
              {rulesModalDraw.rules}
            </div>
            {rulesModalDraw.prizes.length > 0 && (
              <div className="rounded-xl bg-amber-500/10 border border-amber-400/25 p-3 text-xs text-amber-200">
                <span className="font-semibold text-amber-300 block mb-0.5">Prize Pool</span>
                <span>{rulesModalDraw.prizes[0].description || rulesModalDraw.prizes[0].valueDisplay}</span>
              </div>
            )}
            <div className="flex justify-end">
              <button
                type="button"
                onClick={() => setRulesModalDraw(null)}
                className="px-4 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs font-semibold text-white cursor-pointer"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ==================== MODAL: FORGOT PASSWORD & VERIFY RESET TOKEN ==================== */}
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

      {/* ==================== MODAL: PRIVACY, POPIA & TERMS ==================== */}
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
                <strong className="text-white">POPIA Data Protection:</strong> Customer registration
                records, entry tickets, and prize verification logs are stored strictly within the
                dedicated DRAWMASTER PostgreSQL database for promotional eligibility validation,
                winner notification, and statutory audit compliance.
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
    </div>
  );
}
