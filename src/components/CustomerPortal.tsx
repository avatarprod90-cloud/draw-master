import { useCallback, useEffect, useState, type FormEvent } from 'react';
import {
  ArrowRight,
  Award,
  Calendar,
  ChevronLeft,
  ChevronRight,
  CircleCheck,
  CircleUserRound,
  Clock,
  FileText,
  House,
  Layers,
  Maximize2,
  Menu,
  Minimize2,
  Pause,
  Play,
  ReceiptText,
  ShieldCheck,
  Ticket,
  Trophy,
  UserCheck,
  X,
} from 'lucide-react';
import type {
  AuthUser,
  CustomerOverview,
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
  getCountdown,
  getDashboardBillboardUrl,
  getNextDrawIso,
  setAuthToken,
} from '../lib/api.ts';
import { BrandLogo } from './BrandLogo.tsx';
import { SmartPoster } from './SmartPoster.tsx';

type CustomerTabId = 'dashboard' | 'promotions' | 'entries' | 'results';

const CUSTOMER_SECTION_HEADERS: Record<CustomerTabId, { title: string; subtitle: string }> = {
  dashboard: {
    title: 'Draw Management',
    subtitle: 'Explore active promotional draws, countdowns, and your verified entries',
  },
  promotions: {
    title: 'All Promotional Draws',
    subtitle: 'Browse active, upcoming, and draft Betlink promotional campaigns',
  },
  entries: {
    title: 'My Draw Entries',
    subtitle: 'Track your verified vouchers, ticket references, and eligibility standing',
  },
  results: {
    title: 'Official Results',
    subtitle: 'Audited and finalized draw winners with verification receipts',
  },
};

const SLIDE_STATUS_PRIORITY: Record<DrawStatus, number> = {
  active: 0,
  upcoming: 1,
  paused: 2,
  draft: 3,
  completed: 4,
  archived: 5,
};

interface CustomerPortalProps {
  currentUser: AuthUser | null;
  verifiedEntry?: PublicEntryVerifyResult | null;
  onAuthenticated: (user: AuthUser, verifiedEntry?: PublicEntryVerifyResult) => void;
  onOpenAdminLogin: (portal: 'sadmin' | 'admin') => void;
}

export function CustomerPortal({
  currentUser,
  verifiedEntry,
  onAuthenticated,
  onOpenAdminLogin,
}: CustomerPortalProps) {
  const [activeTab, setActiveTab] = useState<CustomerTabId>('dashboard');
  const [mobileOpen, setMobileOpen] = useState(false);
  const [promoFilter, setPromoFilter] = useState<'all' | 'active' | 'upcoming' | 'draft'>('all');
  const [overview, setOverview] = useState<CustomerOverview | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(() =>
    verifiedEntry
      ? `Access granted via ${verifiedEntry.kind === 'voucher' ? 'voucher' : 'ticket'} ${verifiedEntry.code} for "${verifiedEntry.drawTitle}" (${verifiedEntry.campaignCode}).`
      : null
  );
  const [enteringId, setEnteringId] = useState<string | null>(null);
  const [rulesModalDraw, setRulesModalDraw] = useState<Draw | null>(null);
  const [slideIndex, setSlideIndex] = useState(0);
  const [isPlaying, setIsPlaying] = useState(true);
  const [secondScreenOpen, setSecondScreenOpen] = useState(false);
  const [nowMs, setNowMs] = useState(() => Date.now());

  const [scanModalOpen, setScanModalOpen] = useState(false);
  const [scanCode, setScanCode] = useState('');
  const [scanVerifying, setScanVerifying] = useState(false);
  const [scanError, setScanError] = useState<string | null>(null);
  const [scanResult, setScanResult] = useState<PublicEntryVerifyResult | null>(null);

  useEffect(() => {
    const id = setInterval(() => setNowMs(Date.now()), 1000);
    return () => clearInterval(id);
  }, []);

  const loadOverview = useCallback(async () => {
    setLoading(true);
    try {
      if (currentUser?.role === 'customer') {
        const data = await api.get<CustomerOverview>('/api/customer/overview');
        setOverview(data);
      } else {
        const data = await api.get<{ draws: Draw[]; recentWinners: PublicWinnerResult[] }>(
          '/api/public/draws'
        );
        setOverview({
          customer: {
            id: 'public',
            userId: 'public',
            customerCode: 'Public Punter',
            fullName: 'Betlink Punter',
            email: '',
            phone: '',
            idNumber: '',
            dateOfBirth: '',
            kycVerified: false,
            status: 'active',
            termsAcceptedAt: null,
            privacyAcceptedAt: null,
            marketingConsent: false,
            createdAt: new Date().toISOString(),
          },
          promotions: (data.draws || []).map((d) => ({ ...d, myEntry: null })),
          myEntries: [],
          publicResults: data.recentWinners || [],
        });
      }
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Failed to load promotional draws');
    } finally {
      setLoading(false);
    }
  }, [currentUser]);

  useEffect(() => {
    loadOverview();
  }, [loadOverview]);

  const promotions = overview?.promotions ?? [];
  const slideshowDraws = [...promotions]
    .filter((d) => Boolean(getDashboardBillboardUrl(d)))
    .sort((a, b) => SLIDE_STATUS_PRIORITY[a.status] - SLIDE_STATUS_PRIORITY[b.status]);

  useEffect(() => {
    if (!isPlaying || slideshowDraws.length <= 1) return;
    const id = setInterval(() => {
      setSlideIndex((prev) => (prev + 1) % slideshowDraws.length);
    }, 6000);
    return () => clearInterval(id);
  }, [isPlaying, slideshowDraws.length]);

  useEffect(() => {
    if (!secondScreenOpen && !scanModalOpen && !rulesModalDraw) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (rulesModalDraw) setRulesModalDraw(null);
        else if (scanModalOpen) setScanModalOpen(false);
        else if (secondScreenOpen) setSecondScreenOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [secondScreenOpen, scanModalOpen, rulesModalDraw]);

  async function handleEnterPromotion(draw: Draw) {
    setError(null);
    setSuccess(null);
    setEnteringId(draw.id);
    try {
      if (currentUser?.role === 'customer') {
        const res = await api.post<{ entry: { externalRef: string } }>(
          `/api/customer/draws/${draw.id}/enter`
        );
        setSuccess(
          `Entry confirmed for "${draw.title}" · Ticket Reference: ${res.entry.externalRef}`
        );
        await loadOverview();
      } else {
        const res = await api.post<{
          entry: { externalRef: string };
          token: string;
          user: AuthUser;
        }>(`/api/public/draws/${draw.id}/enter`);
        setAuthToken(res.token);
        onAuthenticated(res.user);
        setSuccess(
          `Entry confirmed for "${draw.title}" · Ticket Reference: ${res.entry.externalRef}`
        );
      }
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Unable to enter promotion');
    } finally {
      setEnteringId(null);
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
      if (res.token && res.user) {
        setAuthToken(res.token);
        setScanModalOpen(false);
        setScanCode('');
        onAuthenticated(res.user, res);
        setSuccess(
          `Access granted via ${res.kind === 'voucher' ? 'voucher' : 'ticket'} ${res.code} for "${res.drawTitle}" (${res.campaignCode}).`
        );
        return;
      }
      setScanResult(res);
    } catch (err) {
      setScanError(err instanceof ApiError ? err.message : 'Verification failed');
    } finally {
      setScanVerifying(false);
    }
  }

  const safeSlideIndex = slideshowDraws.length > 0 ? slideIndex % slideshowDraws.length : 0;
  const activeSlide = slideshowDraws[safeSlideIndex] ?? null;
  const activeBillboardUrl = activeSlide ? getDashboardBillboardUrl(activeSlide) : null;
  const slideTopPrize = activeSlide?.prizes?.[0];
  const slideBadge = activeSlide ? STATUS_BADGES[activeSlide.status] : null;
  const countdownTarget =
    activeSlide && (activeSlide.status === 'active' || activeSlide.status === 'upcoming')
      ? activeSlide
      : promotions[0] ?? null;
  const countdown = getCountdown(getNextDrawIso(countdownTarget, nowMs), nowMs);
  const myEligibleTickets =
    overview?.myEntries.reduce((sum, entry) => sum + (entry.eligible ? entry.ticketCount : 0), 0) ??
    0;
  const activeUpcomingCount = promotions.filter(
    (p) => p.status === 'active' || p.status === 'upcoming'
  ).length;
  const headerInfo = CUSTOMER_SECTION_HEADERS[activeTab];

  function goPrevSlide() {
    if (slideshowDraws.length <= 1) return;
    setSlideIndex((prev) => (prev - 1 + slideshowDraws.length) % slideshowDraws.length);
  }

  function goNextSlide() {
    if (slideshowDraws.length <= 1) return;
    setSlideIndex((prev) => (prev + 1) % slideshowDraws.length);
  }

  const navItems: Array<{
    id: CustomerTabId;
    label: string;
    icon: typeof House;
    badge?: number;
  }> = [
    { id: 'dashboard', label: 'Dashboard', icon: House },
    { id: 'promotions', label: 'All Draws', icon: Layers, badge: overview?.promotions.length },
    { id: 'entries', label: 'My Draw Entries', icon: Ticket, badge: overview?.myEntries.length },
    { id: 'results', label: 'Official Results', icon: Trophy, badge: overview?.publicResults.length },
  ];

  const handleSelectNav = (id: CustomerTabId) => {
    setActiveTab(id);
    setMobileOpen(false);
  };

  const sidebarContent = (
    <div className="flex flex-col h-full bg-[#060E21] border-r border-sky-500/20 text-slate-200">
      <div className="px-5 py-5 flex items-center justify-between border-b border-sky-500/15">
        <BrandLogo size="md" subtitle="PUNTER PORTAL" />
        <button
          type="button"
          onClick={() => setMobileOpen(false)}
          aria-label="Close navigation menu"
          className="lg:hidden p-2 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800/70"
        >
          <X className="w-5 h-5" />
        </button>
      </div>

      <nav className="flex-1 px-3 py-4 space-y-1 overflow-y-auto" aria-label="Punter navigation">
        {navItems.map((item) => {
          const Icon = item.icon;
          const active = activeTab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => handleSelectNav(item.id)}
              className={`w-full flex items-center justify-between gap-2 px-3.5 py-2.5 rounded-lg text-sm font-medium transition-colors cursor-pointer ${
                active
                  ? 'bg-gradient-to-r from-sky-600/90 to-blue-700/80 text-white shadow-sm'
                  : 'text-slate-300 hover:bg-slate-800/60 hover:text-white'
              }`}
            >
              <span className="flex items-center gap-3 min-w-0">
                <Icon className={`w-4 h-4 shrink-0 ${active ? 'text-white' : 'text-sky-400/80'}`} />
                <span className="truncate">{item.label}</span>
              </span>
              {item.badge !== undefined && item.badge > 0 && (
                <span className="font-mono-tabular text-[11px] font-bold px-1.5 py-0.5 rounded bg-amber-400 text-slate-950 shrink-0">
                  {item.badge}
                </span>
              )}
            </button>
          );
        })}

        <div className="pt-3 mt-3 border-t border-slate-800/80 space-y-1">
          <button
            type="button"
            onClick={() => {
              setMobileOpen(false);
              onOpenAdminLogin('sadmin');
            }}
            className="w-full flex items-center gap-3 px-3.5 py-2.5 rounded-lg text-sm font-medium text-slate-300 hover:bg-slate-800/70 hover:text-amber-300 transition-colors cursor-pointer"
          >
            <ShieldCheck className="w-4 h-4 shrink-0 text-amber-400/90" />
            <span>SAdmin Portal</span>
          </button>
          <button
            type="button"
            onClick={() => {
              setMobileOpen(false);
              onOpenAdminLogin('admin');
            }}
            className="w-full flex items-center gap-3 px-3.5 py-2.5 rounded-lg text-sm font-medium text-slate-300 hover:bg-slate-800/70 hover:text-sky-300 transition-colors cursor-pointer"
          >
            <ShieldCheck className="w-4 h-4 shrink-0 text-sky-400/90" />
            <span>Admin Portal</span>
          </button>
        </div>
      </nav>

      <div className="p-4 border-t border-sky-500/15 bg-gradient-to-t from-blue-950/60 via-[#071128] to-transparent">
        <div className="rounded-xl betlink-gold-ring bg-gradient-to-br from-blue-950/75 to-slate-950/90 p-3.5 text-center">
          <p className="font-display text-sm font-extrabold tracking-widest text-gold-3d">
            PLAY · BET · WIN
          </p>
          <p className="text-[11px] text-slate-400 mt-0.5">Four-Month Promotional Draw Suite</p>
        </div>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen betlink-canvas flex">
      <aside className="hidden lg:block fixed inset-y-0 left-0 z-30 w-64">{sidebarContent}</aside>
      <div className="hidden lg:block w-64 shrink-0" aria-hidden="true" />
      {mobileOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div
            className="fixed inset-0 bg-black/70 backdrop-blur-xs"
            onClick={() => setMobileOpen(false)}
            aria-hidden="true"
          />
          <aside className="relative w-72 max-w-[82vw] h-full z-10">{sidebarContent}</aside>
        </div>
      )}

      <div className="flex-1 min-w-0 flex flex-col">
        <header className="sticky top-0 z-20 px-4 sm:px-6 lg:px-8 py-4 border-b border-sky-500/15 bg-[#050C1D]/90 backdrop-blur-md flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileOpen(true)}
              aria-label="Open navigation menu"
              className="lg:hidden p-2 rounded-lg bg-slate-900 border border-slate-700 text-slate-200 cursor-pointer"
            >
              <Menu className="w-5 h-5" />
            </button>
            <div className="min-w-0">
              <h1 className="font-display text-xl sm:text-2xl font-bold text-white truncate">
                {headerInfo.title}
              </h1>
              <p className="text-xs text-slate-400 truncate">{headerInfo.subtitle}</p>
            </div>
          </div>

          <div className="flex items-center gap-3 shrink-0">
            {currentUser?.role === 'customer' && overview && (
              <span
                className={`hidden md:inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-semibold ${
                  overview.customer.kycVerified
                    ? 'bg-emerald-950/80 text-emerald-300 border border-emerald-500/40'
                    : 'bg-amber-950/70 text-amber-300 border border-amber-500/35'
                }`}
              >
                <UserCheck className="w-3.5 h-3.5" />
                {overview.customer.kycVerified ? 'KYC Verified' : 'Verified Punter'}
              </span>
            )}
            <button
              type="button"
              onClick={() => {
                setScanError(null);
                setScanResult(null);
                setScanModalOpen(true);
              }}
              className="betlink-gold-btn inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-bold whitespace-nowrap cursor-pointer"
            >
              <ReceiptText className="w-4 h-4" />
              <span>Verify / Scan Code</span>
            </button>
            <div className="flex items-center gap-2.5 rounded-xl bg-slate-900/80 border border-slate-700/70 px-3 py-1.5">
              <CircleUserRound className="w-6 h-6 text-sky-400 shrink-0" />
              <div className="text-left hidden sm:block">
                <p className="text-xs font-semibold text-white leading-tight">
                  {currentUser ? currentUser.fullName : 'Betlink Punter'}
                </p>
                <p className="text-[11px] text-amber-300 leading-tight font-mono-tabular">
                  {currentUser && overview ? overview.customer.customerCode : 'Open Access'}
                </p>
              </div>
            </div>
          </div>
        </header>

        <main className="flex-1 p-4 sm:p-6 lg:p-8 max-w-[1440px] w-full mx-auto space-y-5">
          {error && (
            <div
              role="alert"
              className="rounded-xl bg-red-950/80 border border-red-500/40 px-4 py-3 text-sm text-red-200 flex items-center justify-between gap-4"
            >
              <span>{error}</span>
              <button
                type="button"
                onClick={() => setError(null)}
                className="text-xs font-semibold text-red-300 hover:text-white cursor-pointer"
              >
                Dismiss
              </button>
            </div>
          )}

          {success && (
            <div className="rounded-xl bg-emerald-950/75 border border-emerald-500/40 px-4 py-3 text-sm text-emerald-200 flex items-center justify-between gap-4">
              <span>{success}</span>
              <button
                type="button"
                onClick={() => setSuccess(null)}
                className="text-xs font-semibold text-emerald-300 hover:text-white cursor-pointer"
              >
                Dismiss
              </button>
            </div>
          )}

          {loading && !overview ? (
            <div className="betlink-card rounded-2xl p-10 text-center text-sm text-slate-400">
              Loading your DRAWMASTER promotions and draw entries...
            </div>
          ) : (
            <>
              {activeTab === 'dashboard' && (
                <div className="space-y-6">
                  <section className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
                    <div className="betlink-card rounded-2xl p-4 flex items-center gap-4">
                      <div className="w-12 h-12 rounded-xl bg-sky-500/15 border border-sky-400/30 flex items-center justify-center shrink-0">
                        <Calendar className="w-6 h-6 text-sky-400" />
                      </div>
                      <div>
                        <p className="font-mono-tabular text-2xl font-bold text-white">
                          {String(promotions.length).padStart(2, '0')}
                        </p>
                        <p className="text-xs text-slate-400">
                          Promotional Draws · {activeUpcomingCount} live
                        </p>
                      </div>
                    </div>

                    <div className="betlink-card rounded-2xl p-4 flex items-center gap-4">
                      <div className="w-12 h-12 rounded-xl bg-emerald-500/15 border border-emerald-400/30 flex items-center justify-center shrink-0">
                        <Ticket className="w-6 h-6 text-emerald-400" />
                      </div>
                      <div>
                        <p className="font-mono-tabular text-2xl font-bold text-white">
                          {myEligibleTickets}
                        </p>
                        <p className="text-xs text-slate-400">My Eligible Tickets</p>
                      </div>
                    </div>

                    <div className="betlink-card rounded-2xl p-4 flex items-center gap-4">
                      <div className="w-12 h-12 rounded-xl bg-amber-500/15 betlink-gold-ring flex items-center justify-center shrink-0">
                        <Trophy className="w-6 h-6 text-[#f6ca45]" />
                      </div>
                      <div>
                        <p className="font-mono-tabular text-2xl font-bold text-white">
                          {overview?.myEntries.length ?? 0}
                        </p>
                        <p className="text-xs text-slate-400">My Draw Entries</p>
                      </div>
                    </div>

                    <div className="betlink-card rounded-2xl p-4 flex items-center gap-4">
                      <div className="w-12 h-12 rounded-xl bg-purple-500/15 border border-purple-400/30 flex items-center justify-center shrink-0">
                        <Award className="w-6 h-6 text-purple-400" />
                      </div>
                      <div>
                        <p className="font-mono-tabular text-2xl font-bold text-white">
                          {String(overview?.publicResults.length ?? 0).padStart(2, '0')}
                        </p>
                        <p className="text-xs text-slate-400">Published Winners</p>
                      </div>
                    </div>
                  </section>

                  <section className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-stretch">
                    <div className="lg:col-span-8 betlink-card betlink-gold-ring rounded-2xl overflow-hidden relative min-h-[290px] flex flex-col justify-between p-6">
                      {activeSlide && activeBillboardUrl ? (
                        <SmartPoster
                          key={activeSlide.id}
                          src={activeBillboardUrl}
                          alt={activeSlide.title}
                          variant="showcase"
                        />
                      ) : (
                        <div
                          className="absolute inset-0 pointer-events-none"
                          style={{
                            background:
                              'radial-gradient(circle at 80% 35%, rgba(250, 204, 21, 0.16), transparent 42%), radial-gradient(circle at 35% 20%, rgba(56, 189, 248, 0.25), transparent 55%)',
                          }}
                        />
                      )}

                      <div className="relative z-10 flex flex-col justify-between h-full gap-4">
                        <div className="flex items-center justify-between gap-3 flex-wrap">
                          <div className="flex items-center gap-2.5 flex-wrap">
                            <BrandLogo size="sm" />
                            <span className="font-display text-xs font-extrabold tracking-[0.22em] text-gold-3d">
                              LUCKY DRAW CAMPAIGN
                            </span>
                          </div>

                          <div className="flex items-center gap-2 flex-wrap">
                            {slideshowDraws.length > 0 && (
                              <span className="px-2.5 py-1 rounded-md bg-slate-950/80 border border-slate-700/80 text-[11px] font-mono-tabular text-slate-200">
                                Draw {safeSlideIndex + 1} / {slideshowDraws.length}
                              </span>
                            )}
                            {slideshowDraws.length > 1 && (
                              <div className="inline-flex items-center gap-1 rounded-lg bg-slate-950/80 border border-slate-700/80 p-0.5">
                                <button
                                  type="button"
                                  onClick={goPrevSlide}
                                  aria-label="Previous draw slide"
                                  className="p-1.5 rounded text-slate-300 hover:text-white hover:bg-slate-800 cursor-pointer"
                                >
                                  <ChevronLeft className="w-3.5 h-3.5" />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setIsPlaying((p) => !p)}
                                  aria-label={isPlaying ? 'Pause draw slideshow' : 'Play draw slideshow'}
                                  title={isPlaying ? 'Pause slideshow' : 'Play slideshow'}
                                  className="p-1.5 rounded text-amber-300 hover:text-amber-200 hover:bg-slate-800 cursor-pointer"
                                >
                                  {isPlaying ? (
                                    <Pause className="w-3.5 h-3.5" />
                                  ) : (
                                    <Play className="w-3.5 h-3.5" />
                                  )}
                                </button>
                                <button
                                  type="button"
                                  onClick={goNextSlide}
                                  aria-label="Next draw slide"
                                  className="p-1.5 rounded text-slate-300 hover:text-white hover:bg-slate-800 cursor-pointer"
                                >
                                  <ChevronRight className="w-3.5 h-3.5" />
                                </button>
                              </div>
                            )}
                            {activeSlide && (
                              <button
                                type="button"
                                onClick={() => setSecondScreenOpen(true)}
                                title="Open full-screen info board"
                                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-slate-950/85 hover:bg-slate-800 border border-sky-500/35 text-[11px] font-semibold text-sky-300 cursor-pointer"
                              >
                                <Maximize2 className="w-3.5 h-3.5" />
                                <span className="hidden sm:inline">Display View</span>
                              </button>
                            )}
                          </div>
                        </div>

                        {activeSlide ? (
                          <div className="space-y-3">
                            <div className="flex items-center gap-2 flex-wrap">
                              {slideBadge && (
                                <span
                                  className={`px-2.5 py-0.5 rounded text-[11px] font-semibold ${slideBadge.className}`}
                                >
                                  {slideBadge.label}
                                </span>
                              )}
                              <span className="px-2 py-0.5 rounded bg-slate-950/75 border border-slate-700/80 text-[11px] font-mono-tabular text-sky-300">
                                {activeSlide.campaignCode}
                              </span>
                              <span className="text-xs text-slate-300">
                                {activeSlide.drawType} · Cycle #{activeSlide.cycleIndex} (
                                {activeSlide.cycleLabel})
                              </span>
                            </div>

                            <div className={activeBillboardUrl ? 'sm:max-w-[54%]' : ''}>
                              <h2 className="font-display text-2xl sm:text-3xl font-extrabold text-white tracking-tight">
                                {activeSlide.title}
                              </h2>
                              <p className="text-sm text-slate-200 mt-1.5 max-w-xl line-clamp-2">
                                {activeSlide.description}
                              </p>
                            </div>

                            <div
                              className={`flex flex-wrap items-center gap-2.5 pt-1 ${
                                activeBillboardUrl ? 'sm:max-w-[56%]' : ''
                              }`}
                            >
                              {slideTopPrize && (
                                <div className="rounded-lg betlink-gold-frame px-3 py-1.5 font-display text-xs sm:text-sm font-extrabold text-[#1a1002]">
                                  Prize: {slideTopPrize.valueDisplay}
                                </div>
                              )}
                              <div className="rounded-lg bg-slate-950/80 border border-slate-700/80 px-3 py-1.5 text-xs text-slate-200 font-mono-tabular">
                                Draw:{' '}
                                <strong className="text-amber-300">
                                  {formatDrawDateDisplay(
                                    activeSlide.drawDate,
                                    activeSlide.drawScheduleMode,
                                    activeSlide.drawWeekdays
                                  )}
                                </strong>
                              </div>
                              <div className="rounded-lg bg-slate-950/80 border border-slate-700/80 px-3 py-1.5 text-xs text-slate-200 font-mono-tabular">
                                Closes: <strong>{formatDate(activeSlide.closeDate)}</strong>
                              </div>
                            </div>

                            <div className="flex items-center justify-between gap-3 pt-2 border-t border-slate-800/70 flex-wrap">
                              <div className="flex items-center gap-1.5 flex-wrap">
                                {slideshowDraws.map((item, idx) => (
                                  <button
                                    key={item.id}
                                    type="button"
                                    onClick={() => setSlideIndex(idx)}
                                    aria-label={`Show draw ${item.title}`}
                                    title={`${item.campaignCode} · ${item.title}`}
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
                                {activeSlide.myEntry ? (
                                  <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-950/85 border border-emerald-500/40 text-xs font-semibold text-emerald-200">
                                    <CircleCheck className="w-3.5 h-3.5" />
                                    <span>Entered ({activeSlide.myEntry.ticketCount})</span>
                                  </span>
                                ) : (
                                  <button
                                    type="button"
                                    disabled={
                                      activeSlide.status === 'active' &&
                                      enteringId === activeSlide.id
                                    }
                                    onClick={() =>
                                      activeSlide.status === 'active'
                                        ? handleEnterPromotion(activeSlide)
                                        : setActiveTab('promotions')
                                    }
                                    className={`px-3.5 py-1.5 rounded-lg text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60 ${
                                      activeSlide.status === 'active'
                                        ? 'betlink-gold-btn'
                                        : 'betlink-blue-btn'
                                    }`}
                                  >
                                    <span>
                                      {enteringId === activeSlide.id
                                        ? 'Entering...'
                                        : activeSlide.status === 'active'
                                          ? 'Enter Draw'
                                          : 'View Draws'}
                                    </span>
                                    <ArrowRight className="w-3.5 h-3.5" />
                                  </button>
                                )}
                              </div>
                            </div>
                          </div>
                        ) : (
                          <div>
                            <h2 className="font-display text-2xl sm:text-3xl font-extrabold text-white tracking-tight">
                              Promotional Draws Showcase
                            </h2>
                            <p className="text-sm text-slate-300 mt-1.5 max-w-xl">
                              No promotional draws available right now. Check back soon for upcoming
                              campaigns and prize pools.
                            </p>
                          </div>
                        )}
                      </div>
                    </div>

                    <div className="lg:col-span-4 betlink-card rounded-2xl p-5 flex flex-col justify-between">
                      <div>
                        <div className="flex items-center justify-between gap-2">
                          <div className="flex items-center gap-2 text-amber-300">
                            <Clock className="w-5 h-5" />
                            <h3 className="font-display text-base font-bold text-white">Next Draw</h3>
                          </div>
                          {countdownTarget && (
                            <span className="text-[11px] font-mono-tabular text-sky-300 truncate max-w-[140px]">
                              {countdownTarget.campaignCode}
                            </span>
                          )}
                        </div>

                        <div className="mt-4 grid grid-cols-4 gap-2 text-center bg-slate-950/75 border border-sky-500/20 rounded-xl p-3">
                          <div>
                            <p className="font-mono-tabular text-2xl font-bold text-white">
                              {countdown.days}
                            </p>
                            <p className="text-[11px] text-slate-400">Days</p>
                          </div>
                          <div>
                            <p className="font-mono-tabular text-2xl font-bold text-white">
                              {countdown.hours}
                            </p>
                            <p className="text-[11px] text-slate-400">Hrs</p>
                          </div>
                          <div>
                            <p className="font-mono-tabular text-2xl font-bold text-white">
                              {countdown.minutes}
                            </p>
                            <p className="text-[11px] text-slate-400">Min</p>
                          </div>
                          <div>
                            <p className="font-mono-tabular text-2xl font-bold text-amber-300">
                              {countdown.seconds}
                            </p>
                            <p className="text-[11px] text-slate-400">Sec</p>
                          </div>
                        </div>

                        {countdownTarget ? (
                          <div className="mt-4 space-y-2 text-xs">
                            <div className="flex items-center justify-between gap-2">
                              <span className="text-slate-400">Campaign:</span>
                              <span className="font-semibold text-white truncate max-w-[175px]">
                                {countdownTarget.title}
                              </span>
                            </div>
                            <div className="flex items-center justify-between gap-2">
                              <span className="text-slate-400">Draw Type:</span>
                              <span className="px-2 py-0.5 rounded bg-amber-500/15 border border-amber-400/35 text-amber-300 font-semibold">
                                {countdownTarget.drawType}
                              </span>
                            </div>
                            <div className="flex items-center justify-between gap-2">
                              <span className="text-slate-400">Draw Date:</span>
                              <span className="font-mono-tabular font-semibold text-white">
                                {formatDrawDateDisplay(
                                  countdownTarget.drawDate,
                                  countdownTarget.drawScheduleMode,
                                  countdownTarget.drawWeekdays
                                )}
                              </span>
                            </div>
                          </div>
                        ) : (
                          <p className="mt-4 text-xs text-slate-400">
                            No active or upcoming draw scheduled yet.
                          </p>
                        )}
                      </div>

                      <button
                        type="button"
                        disabled={!countdownTarget}
                        onClick={() => countdownTarget && setRulesModalDraw(countdownTarget)}
                        className="mt-4 w-full betlink-blue-btn rounded-lg py-2.5 px-4 text-xs font-bold flex items-center justify-center gap-1.5 disabled:opacity-40 cursor-pointer"
                      >
                        <span>View Rules</span>
                        <ArrowRight className="w-4 h-4" />
                      </button>
                    </div>
                  </section>

                  <section className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
                    <div className="lg:col-span-8 betlink-card rounded-2xl p-5">
                      <div className="flex items-center justify-between gap-4 mb-4">
                        <h3 className="font-display text-base font-bold text-white flex items-center gap-2">
                          <Trophy className="w-4 h-4 text-amber-400" />
                          <span>All Promotional Draws ({promotions.length})</span>
                        </h3>
                        <button
                          type="button"
                          onClick={() => setActiveTab('promotions')}
                          className="text-xs font-semibold text-sky-400 hover:text-sky-300 inline-flex items-center gap-1 cursor-pointer"
                        >
                          <span>View All Draws ({promotions.length})</span>
                          <ArrowRight className="w-3.5 h-3.5" />
                        </button>
                      </div>

                      {promotions.length === 0 ? (
                        <div className="rounded-xl bg-slate-950/60 border border-slate-800/80 p-8 text-center">
                          <p className="text-sm font-medium text-slate-300">
                            No promotional draws available yet.
                          </p>
                        </div>
                      ) : (
                        <div className="overflow-x-auto">
                          <table className="w-full text-left border-collapse">
                            <thead>
                              <tr className="border-b border-slate-800 text-[11px] font-semibold text-slate-400">
                                <th className="py-2.5 pr-3">Draw Name</th>
                                <th className="py-2.5 px-3">Type</th>
                                <th className="py-2.5 px-3">Status</th>
                                <th className="py-2.5 px-3">Start Date</th>
                                <th className="py-2.5 px-3">Close Date</th>
                                <th className="py-2.5 px-3">Draw Date</th>
                                <th className="py-2.5 pl-3 text-right">Actions</th>
                              </tr>
                            </thead>
                            <tbody className="divide-y divide-slate-800/70 text-xs">
                              {promotions.map((draw) => {
                                const badge = STATUS_BADGES[draw.status];
                                return (
                                  <tr key={draw.id} className="hover:bg-slate-900/50 transition-colors">
                                    <td className="py-3 pr-3 font-semibold text-white">
                                      <div className="truncate max-w-[180px]">{draw.title}</div>
                                      <div className="text-[11px] font-mono-tabular text-slate-400">
                                        {draw.campaignCode}
                                      </div>
                                    </td>
                                    <td className="py-3 px-3 text-slate-300 whitespace-nowrap">
                                      {draw.drawType}
                                    </td>
                                    <td className="py-3 px-3 whitespace-nowrap">
                                      <span
                                        className={`px-2 py-0.5 rounded text-[11px] font-semibold ${badge.className}`}
                                      >
                                        {badge.label}
                                      </span>
                                    </td>
                                    <td className="py-3 px-3 font-mono-tabular text-slate-300 whitespace-nowrap">
                                      {formatDate(draw.startDate)}
                                    </td>
                                    <td className="py-3 px-3 font-mono-tabular text-slate-300 whitespace-nowrap">
                                      {formatDate(draw.closeDate)}
                                    </td>
                                    <td className="py-3 px-3 font-mono-tabular text-amber-300 whitespace-nowrap">
                                      {formatDrawDateDisplay(
                                        draw.drawDate,
                                        draw.drawScheduleMode,
                                        draw.drawWeekdays
                                      )}
                                    </td>
                                    <td className="py-3 pl-3 text-right whitespace-nowrap">
                                      <button
                                        type="button"
                                        onClick={() => setRulesModalDraw(draw)}
                                        className="betlink-blue-btn px-3 py-1 rounded text-xs font-semibold cursor-pointer"
                                      >
                                        View
                                      </button>
                                    </td>
                                  </tr>
                                );
                              })}
                            </tbody>
                          </table>
                        </div>
                      )}
                    </div>

                    <div className="lg:col-span-4 betlink-card rounded-2xl p-5">
                      <h3 className="font-display text-base font-bold text-white mb-4">
                        Quick Actions
                      </h3>
                      <div className="space-y-2.5">
                        <button
                          type="button"
                          onClick={() => {
                            setScanError(null);
                            setScanResult(null);
                            setScanModalOpen(true);
                          }}
                          className="w-full betlink-gold-btn rounded-lg py-2.5 px-4 text-sm font-bold flex items-center justify-center gap-2 cursor-pointer"
                        >
                          <ReceiptText className="w-4 h-4" />
                          <span>Verify / Scan Code</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => setActiveTab('promotions')}
                          className="w-full betlink-blue-btn rounded-lg py-2.5 px-4 text-sm font-semibold flex items-center justify-center gap-2 cursor-pointer"
                        >
                          <Layers className="w-4 h-4" />
                          <span>Browse All Draws</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => setActiveTab('entries')}
                          className="w-full betlink-blue-btn rounded-lg py-2.5 px-4 text-sm font-semibold flex items-center justify-center gap-2 cursor-pointer"
                        >
                          <Ticket className="w-4 h-4" />
                          <span>My Draw Entries ({overview?.myEntries.length ?? 0})</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => setActiveTab('results')}
                          className="w-full betlink-blue-btn rounded-lg py-2.5 px-4 text-sm font-semibold flex items-center justify-center gap-2 cursor-pointer"
                        >
                          <Trophy className="w-4 h-4" />
                          <span>Official Results ({overview?.publicResults.length ?? 0})</span>
                        </button>
                        {activeSlide && (
                          <button
                            type="button"
                            onClick={() => setSecondScreenOpen(true)}
                            className="w-full rounded-lg py-2.5 px-4 text-sm font-semibold bg-slate-900 hover:bg-slate-800 border border-slate-700 text-slate-200 flex items-center justify-center gap-2 cursor-pointer"
                          >
                            <Maximize2 className="w-4 h-4 text-sky-400" />
                            <span>Open Display View</span>
                          </button>
                        )}
                      </div>
                    </div>
                  </section>
                </div>
              )}

              {activeTab === 'promotions' && (
                <section className="space-y-4">
                  {promotions.length > 0 && (
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <div className="inline-flex flex-wrap items-center gap-1 p-1 rounded-xl bg-slate-950/80 border border-slate-800">
                        {(
                          [
                            { id: 'all', label: 'All Draws' },
                            { id: 'active', label: 'Active' },
                            { id: 'upcoming', label: 'Upcoming' },
                            { id: 'draft', label: 'Draft / Proposed' },
                          ] as const
                        ).map((tab) => (
                          <button
                            key={tab.id}
                            type="button"
                            onClick={() => setPromoFilter(tab.id)}
                            className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                              promoFilter === tab.id
                                ? 'bg-sky-600 text-white'
                                : 'text-slate-400 hover:text-white'
                            }`}
                          >
                            {tab.label}
                          </button>
                        ))}
                      </div>
                      <span className="text-xs text-slate-400 font-mono-tabular">
                        {
                          promotions.filter((p) => promoFilter === 'all' || p.status === promoFilter)
                            .length
                        }{' '}
                        campaigns shown
                      </span>
                    </div>
                  )}

                  {promotions.length === 0 ? (
                    <div className="betlink-card rounded-2xl p-10 text-center space-y-2">
                      <Trophy className="w-10 h-10 text-slate-600 mx-auto" />
                      <h2 className="font-display text-lg font-bold text-white">
                        No Promotional Draws Available Yet
                      </h2>
                      <p className="text-sm text-slate-400 max-w-md mx-auto">
                        Administrators have not added any promotional campaigns yet. Check back soon
                        or inspect finalized draw results.
                      </p>
                    </div>
                  ) : (
                    <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
                      {promotions
                        .filter((p) => promoFilter === 'all' || p.status === promoFilter)
                        .map((promo) => {
                          const badge = STATUS_BADGES[promo.status];
                          const entered = !!promo.myEntry;
                          const isActive = promo.status === 'active';
                          return (
                            <article
                              key={promo.id}
                              className={`betlink-card rounded-2xl overflow-hidden flex flex-col ${
                                isActive ? 'betlink-gold-ring' : ''
                              }`}
                            >
                              <div className="relative bg-slate-950 border-b border-slate-800">
                                <SmartPoster
                                  src={promo.posterUrl}
                                  alt={promo.title}
                                  title={promo.title}
                                  subtitle={promo.cycleLabel}
                                  badgeText={promo.campaignCode}
                                  variant="card"
                                />
                                <div className="absolute top-3 left-3 right-3 z-30 flex items-center justify-between gap-2">
                                  <span
                                    className={`px-2.5 py-0.5 rounded-md text-xs font-semibold ${badge.className}`}
                                  >
                                    {badge.label}
                                  </span>
                                  <span className="px-2 py-0.5 rounded-md text-xs font-mono-tabular bg-slate-950/90 text-sky-300 border border-slate-700/70">
                                    {promo.campaignCode}
                                  </span>
                                </div>
                              </div>

                              <div className="p-5 flex-1 flex flex-col justify-between gap-4">
                                <div className="space-y-3">
                                  <div>
                                    <p className="text-xs font-semibold text-sky-300">
                                      {promo.drawType} · {promo.cycleMonths}-Month Cycle
                                    </p>
                                    <h2 className="font-display text-lg font-bold text-white mt-0.5">
                                      {promo.title}
                                    </h2>
                                    <p className="text-sm text-slate-300 mt-1 line-clamp-2">
                                      {promo.description}
                                    </p>
                                  </div>

                                  <div className="grid grid-cols-2 gap-2 text-xs rounded-xl bg-slate-950/70 border border-slate-800/80 p-3">
                                    <div>
                                      <span className="text-slate-400 block">Selected Day</span>
                                      <span className="text-amber-300 font-mono-tabular font-semibold">
                                        {formatDrawDateDisplay(
                                          promo.drawDate,
                                          promo.drawScheduleMode,
                                          promo.drawWeekdays
                                        )}
                                      </span>
                                    </div>
                                    <div>
                                      <span className="text-slate-400 block">Cycle Closes</span>
                                      <span className="text-slate-100 font-mono-tabular font-semibold">
                                        {formatDate(promo.closeDate)}
                                      </span>
                                    </div>
                                  </div>

                                  {promo.prizes.length > 0 && (
                                    <div className="space-y-1">
                                      <p className="text-xs font-semibold text-slate-400">
                                        Prize Pool
                                      </p>
                                      <div className="rounded-lg bg-amber-500/10 betlink-gold-ring px-3 py-2 text-xs text-amber-200">
                                        <strong className="font-mono-tabular">
                                          {promo.prizes[0].valueDisplay}
                                        </strong>
                                        {promo.prizes[0].description && (
                                          <span className="block text-[11px] text-amber-100/80 mt-0.5 line-clamp-2">
                                            {promo.prizes[0].description}
                                          </span>
                                        )}
                                      </div>
                                    </div>
                                  )}
                                </div>

                                <div className="pt-3 border-t border-slate-800/80 flex flex-wrap items-center justify-between gap-2">
                                  <button
                                    type="button"
                                    onClick={() => setRulesModalDraw(promo)}
                                    className="inline-flex items-center gap-1.5 text-xs font-semibold text-sky-300 hover:text-sky-200 cursor-pointer"
                                  >
                                    <FileText className="w-3.5 h-3.5" />
                                    <span>Official Rules</span>
                                  </button>

                                  {entered && promo.myEntry ? (
                                    <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-950/80 border border-emerald-500/40 text-xs font-semibold text-emerald-200">
                                      <CircleCheck className="w-4 h-4" />
                                      <span>
                                        Entered ({promo.myEntry.ticketCount}{' '}
                                        {promo.myEntry.ticketCount === 1 ? 'ticket' : 'tickets'})
                                      </span>
                                    </span>
                                  ) : (
                                    <button
                                      type="button"
                                      disabled={!isActive || enteringId === promo.id}
                                      onClick={() => handleEnterPromotion(promo)}
                                      className={`px-4 py-2 rounded-lg text-xs font-bold flex items-center gap-1.5 cursor-pointer disabled:opacity-60 ${
                                        isActive
                                          ? 'betlink-gold-btn'
                                          : 'bg-slate-800 text-slate-300 border border-slate-700'
                                      }`}
                                    >
                                      <Ticket className="w-3.5 h-3.5" />
                                      <span>
                                        {enteringId === promo.id
                                          ? 'Entering...'
                                          : isActive
                                            ? 'Enter Promotion'
                                            : promo.status === 'draft'
                                              ? 'Draft · Coming Soon'
                                              : promo.status === 'completed'
                                                ? 'Draw Completed'
                                                : 'Opens Soon'}
                                      </span>
                                    </button>
                                  )}
                                </div>
                              </div>
                            </article>
                          );
                        })}
                    </div>
                  )}
                </section>
              )}

              {activeTab === 'entries' && (
                <section className="betlink-card rounded-2xl overflow-hidden">
                  <div className="px-5 py-4 border-b border-slate-800 flex items-center justify-between">
                    <h2 className="font-display text-base font-bold text-white">
                      My Promotional Draw Entries
                    </h2>
                    <span className="text-xs text-slate-400 font-mono-tabular">
                      {overview?.myEntries.length ?? 0} records
                    </span>
                  </div>
                  {overview && overview.myEntries.length === 0 ? (
                    <div className="p-10 text-center text-sm text-slate-400">
                      You have not entered any promotional draws yet. Select an active promotion to
                      register your entry.
                    </div>
                  ) : (
                    <div className="overflow-x-auto">
                      <table className="w-full text-left text-sm">
                        <thead className="bg-slate-950/60 text-xs uppercase text-slate-400 border-b border-slate-800">
                          <tr>
                            <th className="px-4 py-3">Campaign</th>
                            <th className="px-4 py-3">Ticket Ref</th>
                            <th className="px-4 py-3">Tickets</th>
                            <th className="px-4 py-3">Eligibility</th>
                            <th className="px-4 py-3">Draw Date</th>
                            <th className="px-4 py-3">Outcome</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-800/70">
                          {overview?.myEntries.map((entry) => (
                            <tr key={entry.id} className="hover:bg-slate-900/40">
                              <td className="px-4 py-3">
                                <p className="font-semibold text-white">{entry.drawTitle}</p>
                                <p className="text-xs text-slate-400 font-mono-tabular">
                                  {entry.campaignCode} · {entry.cycleLabel}
                                </p>
                              </td>
                              <td className="px-4 py-3 font-mono-tabular text-sky-300 text-xs">
                                {entry.externalRef}
                              </td>
                              <td className="px-4 py-3 font-mono-tabular font-semibold text-white">
                                {entry.ticketCount}
                              </td>
                              <td className="px-4 py-3">
                                {entry.eligible ? (
                                  <span className="px-2 py-0.5 rounded text-xs font-semibold bg-emerald-950/80 text-emerald-300 border border-emerald-500/40">
                                    Eligible
                                  </span>
                                ) : (
                                  <span className="px-2 py-0.5 rounded text-xs font-semibold bg-red-950/80 text-red-300 border border-red-500/40">
                                    Ineligible
                                  </span>
                                )}
                              </td>
                              <td className="px-4 py-3 font-mono-tabular text-xs text-slate-300">
                                {formatDate(entry.drawDate)}
                              </td>
                              <td className="px-4 py-3">
                                {entry.isWinner ? (
                                  <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded bg-amber-500/20 text-amber-300 border border-amber-400/40 text-xs font-bold">
                                    <Award className="w-3.5 h-3.5" />
                                    Confirmed Winner
                                  </span>
                                ) : (
                                  <span className="text-xs text-slate-400 capitalize">
                                    Draw {entry.drawStatus}
                                  </span>
                                )}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </section>
              )}

              {activeTab === 'results' && (
                <section className="betlink-card rounded-2xl overflow-hidden">
                  <div className="px-5 py-4 border-b border-slate-800 flex items-center justify-between">
                    <div>
                      <h2 className="font-display text-base font-bold text-white">
                        Audited &amp; Finalized Draw Winners
                      </h2>
                      <p className="text-xs text-slate-400 mt-0.5">
                        Names are privacy-masked; verification hashes match official Selection
                        Certificates.
                      </p>
                    </div>
                  </div>
                  {overview && overview.publicResults.length === 0 ? (
                    <div className="p-10 text-center text-sm text-slate-400">
                      No finalized winners have been published yet.
                    </div>
                  ) : (
                    <div className="overflow-x-auto">
                      <table className="w-full text-left text-sm">
                        <thead className="bg-slate-950/60 text-xs uppercase text-slate-400 border-b border-slate-800">
                          <tr>
                            <th className="px-4 py-3">Campaign</th>
                            <th className="px-4 py-3">Prize</th>
                            <th className="px-4 py-3">Winner (Masked)</th>
                            <th className="px-4 py-3">Finalized</th>
                            <th className="px-4 py-3">Audit Receipt</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-800/70">
                          {overview?.publicResults.map((res) => (
                            <tr key={res.id} className="hover:bg-slate-900/40">
                              <td className="px-4 py-3">
                                <p className="font-semibold text-white">{res.drawTitle}</p>
                                <p className="text-xs text-slate-400 font-mono-tabular">
                                  {res.campaignCode} · {res.cycleLabel}
                                </p>
                              </td>
                              <td className="px-4 py-3">
                                <p className="text-white font-medium">{res.prizeTitle}</p>
                                <p className="text-xs font-mono-tabular text-amber-300 font-semibold">
                                  {res.prizeValue}
                                </p>
                              </td>
                              <td className="px-4 py-3 text-slate-200">
                                {res.winnerDisplay}{' '}
                                <span className="text-xs text-slate-400 font-mono-tabular">
                                  ({res.entrantRef})
                                </span>
                              </td>
                              <td className="px-4 py-3 text-xs font-mono-tabular text-slate-300">
                                {formatDateTime(res.finalizedAt)}
                              </td>
                              <td className="px-4 py-3 font-mono-tabular text-xs text-sky-300">
                                {res.auditReceiptHash.slice(0, 16)}…
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </section>
              )}
            </>
          )}
        </main>
      </div>

      {secondScreenOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Promotional display view"
          className="fixed inset-0 z-50 betlink-canvas overflow-y-auto p-4 sm:p-6 lg:p-8 flex flex-col gap-6"
        >
          <div className="max-w-[1600px] w-full mx-auto flex flex-wrap items-center justify-between gap-4 border-b border-sky-500/20 pb-4">
            <div className="flex items-center gap-4">
              <BrandLogo size="md" subtitle="PROMOTIONAL DISPLAY VIEW" />
              <div className="hidden md:block h-8 w-px bg-slate-800" />
              <p className="hidden md:block text-xs text-slate-300">
                Live promotional draw showcase, countdown timer, and campaign lineup
              </p>
            </div>
            <div className="flex items-center gap-2">
              {slideshowDraws.length > 1 && (
                <div className="inline-flex items-center gap-1 rounded-lg bg-slate-900/90 border border-slate-700 p-1">
                  <button
                    type="button"
                    onClick={goPrevSlide}
                    aria-label="Previous slide"
                    className="p-1.5 rounded text-slate-300 hover:text-white hover:bg-slate-800 cursor-pointer"
                  >
                    <ChevronLeft className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => setIsPlaying((p) => !p)}
                    className="px-2.5 py-1 rounded text-xs font-semibold text-amber-300 hover:bg-slate-800 inline-flex items-center gap-1 cursor-pointer"
                  >
                    {isPlaying ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
                    <span>{isPlaying ? 'Pause' : 'Play'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={goNextSlide}
                    aria-label="Next slide"
                    className="p-1.5 rounded text-slate-300 hover:text-white hover:bg-slate-800 cursor-pointer"
                  >
                    <ChevronRight className="w-4 h-4" />
                  </button>
                </div>
              )}
              <button
                type="button"
                onClick={() => setSecondScreenOpen(false)}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-slate-900 hover:bg-slate-800 border border-slate-700 text-xs font-semibold text-white cursor-pointer"
              >
                <Minimize2 className="w-4 h-4 text-sky-400" />
                <span>Exit Display</span>
              </button>
            </div>
          </div>

          <div className="max-w-[1600px] w-full mx-auto grid grid-cols-1 lg:grid-cols-12 gap-5 flex-1">
            <div className="lg:col-span-8 betlink-card betlink-gold-ring rounded-2xl overflow-hidden relative min-h-[380px] p-7 flex flex-col justify-between">
              {activeSlide && activeBillboardUrl ? (
                <SmartPoster
                  key={`fs-${activeSlide.id}`}
                  src={activeBillboardUrl}
                  alt={activeSlide.title}
                  variant="showcase"
                />
              ) : (
                <div
                  className="absolute inset-0 pointer-events-none"
                  style={{
                    background:
                      'radial-gradient(circle at 80% 35%, rgba(250, 204, 21, 0.18), transparent 45%), radial-gradient(circle at 30% 20%, rgba(56, 189, 248, 0.25), transparent 55%)',
                  }}
                />
              )}

              <div className="relative z-10 flex flex-col justify-between h-full gap-6">
                <div className="flex items-center justify-between gap-4 flex-wrap">
                  <span className="font-display text-xs font-extrabold tracking-[0.24em] text-gold-3d">
                    LUCKY DRAW CAMPAIGN SHOWCASE
                  </span>
                  {slideshowDraws.length > 0 && (
                    <span className="px-3 py-1 rounded-full bg-slate-950/80 border border-slate-700 text-xs font-mono-tabular text-sky-300">
                      Slide {safeSlideIndex + 1} of {slideshowDraws.length}
                    </span>
                  )}
                </div>

                {activeSlide && (
                  <div className={`space-y-4 ${activeBillboardUrl ? 'sm:max-w-[54%]' : ''}`}>
                    <div className="flex items-center gap-2.5 flex-wrap">
                      {slideBadge && (
                        <span
                          className={`px-2.5 py-0.5 rounded text-xs font-semibold ${slideBadge.className}`}
                        >
                          {slideBadge.label}
                        </span>
                      )}
                      <span className="font-mono-tabular text-xs text-sky-300">
                        {activeSlide.campaignCode} · {activeSlide.drawType} ·{' '}
                        {activeSlide.cycleMonths}-Month Cycle
                      </span>
                    </div>
                    <h2 className="font-display text-3xl sm:text-4xl font-extrabold text-white tracking-tight">
                      {activeSlide.title}
                    </h2>
                    <p className="text-base text-slate-100">{activeSlide.description}</p>
                    <p className="text-xs text-slate-300 bg-slate-950/65 border border-slate-800/80 rounded-xl px-3.5 py-2.5">
                      <strong className="text-sky-300">Official Rules:</strong> {activeSlide.rules}
                    </p>
                    <div className="flex flex-wrap items-center gap-3 pt-1">
                      {activeSlide.prizes.slice(0, 3).map((prize, idx) => (
                        <div
                          key={prize.id || idx}
                          className="rounded-xl bg-amber-400/15 betlink-gold-ring px-4 py-2 text-xs text-amber-200"
                        >
                          <span className="block text-[10px] uppercase tracking-wider text-amber-200">
                            {prize.title}
                          </span>
                          <strong className="font-display text-base text-gold-3d font-extrabold">
                            {prize.valueDisplay}
                          </strong>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {slideshowDraws.length > 0 && (
                  <div className="flex items-center gap-2 pt-3 border-t border-slate-800/70 flex-wrap">
                    {slideshowDraws.map((item, idx) => (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => setSlideIndex(idx)}
                        className={`px-2.5 py-1 rounded-lg text-[11px] font-bold transition-colors cursor-pointer ${
                          idx === safeSlideIndex
                            ? 'betlink-gold-btn'
                            : 'bg-slate-950/80 text-slate-300 border border-slate-800 hover:border-slate-600'
                        }`}
                      >
                        {item.campaignCode}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            </div>

            <div className="lg:col-span-4 flex flex-col gap-5">
              <div className="betlink-card rounded-2xl p-6">
                <div className="flex items-center gap-2 text-amber-300 mb-4">
                  <Clock className="w-5 h-5" />
                  <h3 className="font-display text-lg font-bold text-white">Next Draw</h3>
                </div>
                <div className="grid grid-cols-4 gap-2 text-center bg-slate-950/80 border border-sky-500/20 rounded-xl p-3.5">
                  <div>
                    <p className="font-mono-tabular text-3xl font-bold text-white">
                      {countdown.days}
                    </p>
                    <p className="text-[11px] text-slate-400">Days</p>
                  </div>
                  <div>
                    <p className="font-mono-tabular text-3xl font-bold text-white">
                      {countdown.hours}
                    </p>
                    <p className="text-[11px] text-slate-400">Hrs</p>
                  </div>
                  <div>
                    <p className="font-mono-tabular text-3xl font-bold text-white">
                      {countdown.minutes}
                    </p>
                    <p className="text-[11px] text-slate-400">Min</p>
                  </div>
                  <div>
                    <p className="font-mono-tabular text-3xl font-bold text-amber-300">
                      {countdown.seconds}
                    </p>
                    <p className="text-[11px] text-slate-400">Sec</p>
                  </div>
                </div>
                {countdownTarget && (
                  <div className="mt-4 space-y-1.5 text-xs">
                    <p className="text-white font-semibold truncate">{countdownTarget.title}</p>
                    <p className="text-slate-400">
                      Schedule:{' '}
                      <span className="text-amber-300 font-mono-tabular font-semibold">
                        {formatDrawDateDisplay(
                          countdownTarget.drawDate,
                          countdownTarget.drawScheduleMode,
                          countdownTarget.drawWeekdays
                        )}
                      </span>
                    </p>
                  </div>
                )}
              </div>

              <div className="betlink-card rounded-2xl p-6 flex-1 flex flex-col">
                <h3 className="font-display text-base font-bold text-white flex items-center justify-between gap-2 mb-3">
                  <span className="flex items-center gap-2">
                    <Trophy className="w-4 h-4 text-amber-400" />
                    <span>All Campaign Lineup</span>
                  </span>
                  <span className="text-xs font-mono-tabular text-sky-300">
                    {slideshowDraws.length} draws
                  </span>
                </h3>
                <div className="space-y-2 overflow-y-auto pr-1">
                  {slideshowDraws.map((item, idx) => (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => setSlideIndex(idx)}
                      className={`w-full text-left rounded-xl px-3 py-2.5 border transition-colors flex items-center justify-between gap-2 cursor-pointer ${
                        idx === safeSlideIndex
                          ? 'bg-sky-950/60 border-sky-400/50 text-white'
                          : 'bg-slate-950/50 border-slate-800/80 text-slate-300 hover:bg-slate-900/80'
                      }`}
                    >
                      <div className="min-w-0">
                        <p className="text-xs font-bold truncate">{item.title}</p>
                        <p className="text-[11px] font-mono-tabular text-slate-400 truncate">
                          {item.campaignCode} ·{' '}
                          {formatDrawDateDisplay(
                            item.drawDate,
                            item.drawScheduleMode,
                            item.drawWeekdays
                          )}
                        </p>
                      </div>
                      <span
                        className={`px-2 py-0.5 rounded text-[10px] font-semibold shrink-0 ${
                          STATUS_BADGES[item.status].className
                        }`}
                      >
                        {STATUS_BADGES[item.status].label}
                      </span>
                    </button>
                  ))}
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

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
                <label htmlFor="punter-scan-code-input" className="block text-xs text-slate-300 mb-1.5">
                  Voucher Code or Ticket Reference
                </label>
                <input
                  id="punter-scan-code-input"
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
                <div
                  className={`rounded-xl bg-slate-950/85 border p-3.5 space-y-2 text-xs ${
                    scanResult.eligible ? 'border-emerald-500/40' : 'border-amber-500/40'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span
                      className={`inline-flex items-center gap-1.5 font-semibold ${
                        scanResult.eligible ? 'text-emerald-300' : 'text-amber-300'
                      }`}
                    >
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
                  {!scanResult.eligible && (
                    <p className="text-amber-200">
                      This entry is currently void or ineligible.
                    </p>
                  )}
                  <p className="text-white font-semibold">
                    {scanResult.drawTitle}{' '}
                    <span className="font-mono-tabular text-sky-300">
                      ({scanResult.campaignCode})
                    </span>
                  </p>
                </div>
              )}

              <div className="flex items-center justify-end gap-3 pt-1">
                <button
                  type="button"
                  onClick={() => setScanModalOpen(false)}
                  className="px-3.5 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs font-semibold text-white cursor-pointer"
                >
                  Cancel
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

      {rulesModalDraw && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/75 backdrop-blur-xs">
          <div className="w-full max-w-lg betlink-card rounded-2xl p-6 space-y-4">
            <div className="flex items-start justify-between gap-4 border-b border-slate-800 pb-3">
              <div>
                <p className="text-xs font-mono-tabular text-sky-300">
                  {rulesModalDraw.campaignCode}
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
            <div className="max-h-72 overflow-y-auto text-sm text-slate-200 whitespace-pre-wrap leading-relaxed bg-slate-950/60 border border-slate-800 rounded-xl p-4">
              {rulesModalDraw.rules}
            </div>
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
    </div>
  );
}
