import { useCallback, useEffect, useState, type ChangeEvent, type FormEvent } from 'react';
import {
  Archive,
  ArrowRight,
  Ban,
  BellRing,
  Calendar,
  CalendarCheck2,
  CalendarClock,
  ChartColumn,
  CircleCheck,
  CircleX,
  Clock,
  DatabaseBackup,
  Download,
  FileDown,
  FileSpreadsheet,
  FileText,
  History,
  House,
  Layers,
  LogOut,
  Plus,
  RefreshCw,
  Search,
  Settings,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Trash2,
  Trophy,
  Upload,
  UserCheck,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import type {
  AdminSectionId,
  AuditLog,
  AuthUser,
  BackupRecord,
  CustomerRecord,
  CycleNotification,
  DashboardSummary,
  Draw,
  DrawHistoryItem,
  DrawStatus,
  Entrant,
  ImportBatch,
  ReportsSummary,
  UserRole,
  Winner,
} from '../types.ts';
import {
  ApiError,
  ROLE_LABELS,
  STATUS_BADGES,
  api,
  canEditRole,
  downloadFile,
  formatBytes,
  formatDate,
  formatDateTime,
  formatDrawDateDisplay,
  getCountdown,
  getDashboardBillboardUrl,
  getNextDrawIso,
  isAdminRole,
} from '../lib/api.ts';
import { BrandLogo } from './BrandLogo.tsx';
import { SmartPoster } from './SmartPoster.tsx';
import type { PosterTheme } from '../lib/posterTheme.ts';

interface SidebarProps {
  activeSection: AdminSectionId;
  onNavigate: (id: AdminSectionId) => void;
  onLogout: () => void;
  userRole: UserRole;
  dueCyclesCount: number;
  pendingWinnersCount: number;
  mobileOpen: boolean;
  onCloseMobile: () => void;
  posterTheme?: PosterTheme;
}

export function Sidebar({
  activeSection,
  onNavigate,
  onLogout,
  userRole,
  dueCyclesCount,
  pendingWinnersCount,
  mobileOpen,
  onCloseMobile,
  posterTheme,
}: SidebarProps) {

  const navItems: Array<{
    id: AdminSectionId;
    label: string;
    icon: typeof House;
    badge?: number;
  }> = [
    { id: 'dashboard', label: 'Dashboard', icon: House },
    { id: 'draws', label: 'All Draws', icon: Layers },
    { id: 'schedule', label: 'Draw Schedule', icon: CalendarClock, badge: dueCyclesCount },
    { id: 'entrants', label: 'Entrants', icon: Users },
    ...(isAdminRole(userRole)
      ? [{ id: 'customers' as AdminSectionId, label: 'Customers', icon: UserCheck }]
      : []),
    { id: 'winners', label: 'Winner Management', icon: Trophy, badge: pendingWinnersCount },
    { id: 'reports', label: 'Reports', icon: ChartColumn },
    { id: 'history', label: 'Draw History', icon: History },
    { id: 'audit', label: 'Audit Logs', icon: FileText },
    { id: 'settings', label: 'Settings', icon: Settings },
  ];

  const handleSelect = (id: AdminSectionId) => {
    onNavigate(id);
    onCloseMobile();
  };

  const sidebarContent = (
    <div
      style={
        posterTheme
          ? { backgroundColor: posterTheme.sidebarBg, borderColor: posterTheme.headerBorder }
          : undefined
      }
      className="flex flex-col h-full bg-[#060E21] border-r border-sky-500/20 text-slate-200 transition-colors duration-300"
    >
      <div
        style={posterTheme ? { borderColor: posterTheme.headerBorder } : undefined}
        className="px-4 sm:px-5 py-4 sm:py-5 flex items-center justify-between gap-2 border-b border-sky-500/15"
      >
        <BrandLogo
          size="md"
          subtitle={userRole === 'sadmin' ? 'SADMIN PORTAL' : 'ADMIN PORTAL'}
        />
        <button
          type="button"
          onClick={onCloseMobile}
          aria-label="Close navigation menu"
          className="lg:hidden min-h-[40px] min-w-[40px] inline-flex items-center justify-center shrink-0 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800/70"
        >
          <X className="w-5 h-5" />
        </button>
      </div>

      <nav className="flex-1 px-3 py-4 space-y-1 overflow-y-auto" aria-label="Main navigation">

        {navItems.map((item) => {
          const Icon = item.icon;
          const active = activeSection === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => handleSelect(item.id)}
              style={
                active && posterTheme
                  ? { backgroundImage: posterTheme.activeChipBg }
                  : undefined
              }
              className={`w-full min-h-[44px] flex items-center justify-between gap-2 px-3.5 py-2.5 rounded-lg text-sm font-medium transition-colors cursor-pointer ${
                active
                  ? 'bg-gradient-to-r from-sky-600/90 to-blue-700/80 text-white shadow-sm'
                  : 'text-slate-300 hover:bg-slate-800/60 hover:text-white'
              }`}
            >
              <span className="flex items-center gap-3 min-w-0">
                <Icon
                  style={
                    !active && posterTheme ? { color: posterTheme.primarySoft } : undefined
                  }
                  className={`w-4 h-4 shrink-0 ${active ? 'text-white' : 'text-sky-400/80'}`}
                />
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

        <div className="pt-3 mt-3 border-t border-slate-800/80">
          <button
            type="button"
            onClick={onLogout}
            className="w-full min-h-[44px] flex items-center gap-3 px-3.5 py-2.5 rounded-lg text-sm font-medium text-slate-300 hover:bg-red-950/40 hover:text-red-200 transition-colors cursor-pointer"
          >
            <LogOut className="w-4 h-4 shrink-0 text-slate-400" />
            <span>Logout</span>
          </button>
        </div>
      </nav>

      <div
        style={posterTheme ? { borderColor: posterTheme.headerBorder } : undefined}
        className="p-4 border-t border-sky-500/15 bg-gradient-to-t from-blue-950/60 via-[#071128] to-transparent"
      >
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
    <>
      <aside className="hidden lg:block fixed inset-y-0 left-0 z-30 w-64">{sidebarContent}</aside>
      <div className="hidden lg:block w-64 shrink-0" aria-hidden="true" />
      {mobileOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div
            className="fixed inset-0 bg-black/70 backdrop-blur-xs"
            onClick={onCloseMobile}
            aria-hidden="true"
          />
          <aside className="relative w-72 max-w-[85vw] h-full z-10">{sidebarContent}</aside>
        </div>
      )}
    </>
  );
}

interface DashboardViewProps {
  summary: DashboardSummary | null;
  draws: Draw[];
  loading: boolean;
  userRole: UserRole;
  onNavigate: (id: AdminSectionId) => void;
  onCreateDraw: () => void;
  onViewDraw: (draw: Draw) => void;
  onPreviewNextCycle: (draw: Draw) => void;
  onCreateBackup: () => void;
  creatingBackup: boolean;
}

const SLIDE_STATUS_PRIORITY: Record<DrawStatus, number> = {
  active: 0,
  upcoming: 1,
  paused: 2,
  draft: 3,
  completed: 4,
  archived: 5,
};

export function DashboardView({
  summary,
  draws,
  loading,
  userRole,
  onNavigate,
  onCreateDraw,
  onViewDraw,
  onPreviewNextCycle,
  onCreateBackup,
  creatingBackup,
}: DashboardViewProps) {
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [slideIndex, setSlideIndex] = useState(0);
  const [slidePaused, setSlidePaused] = useState(false);

  useEffect(() => {
    const id = setInterval(() => setNowMs(Date.now()), 1000);
    return () => clearInterval(id);
  }, []);

  const canCreate = canEditRole(userRole);
  const isAdmin = isAdminRole(userRole);
  const metrics = summary?.metrics ?? {
    upcomingDraws: 0,
    totalEntrants: 0,
    eligibleEntrants: 0,
    winnersRecorded: 0,
    pendingApprovals: 0,
    archivedDraws: 0,
  };

  const slideshowDraws = [...(draws.length > 0 ? draws : summary?.recentDraws ?? [])]
    .filter((d) => Boolean(getDashboardBillboardUrl(d)))
    .sort((a, b) => SLIDE_STATUS_PRIORITY[a.status] - SLIDE_STATUS_PRIORITY[b.status]);

  useEffect(() => {
    if (slideshowDraws.length <= 1 || slidePaused) return;
    const id = setInterval(() => {
      setSlideIndex((prev) => (prev + 1) % slideshowDraws.length);
    }, 6000);
    return () => clearInterval(id);
  }, [slideshowDraws.length, slidePaused]);

  const safeSlideIndex = slideshowDraws.length > 0 ? slideIndex % slideshowDraws.length : 0;
  const activeSlide = slideshowDraws[safeSlideIndex] ?? null;
  const activeBillboardUrl = activeSlide ? getDashboardBillboardUrl(activeSlide) : null;
  const nextDraw = summary?.nextDraw ?? null;
  const countdownTarget =
    activeSlide && (activeSlide.status === 'active' || activeSlide.status === 'upcoming')
      ? activeSlide
      : nextDraw;
  const countdown = getCountdown(getNextDrawIso(countdownTarget, nowMs), nowMs);
  const dueNotifications = (summary?.cycleNotifications || []).filter((n) => n.status === 'due');

  return (
    <div className="space-y-6">
      <section className="grid grid-cols-1 min-[360px]:grid-cols-2 xl:grid-cols-4 gap-3 sm:gap-4">
        <div className="betlink-card rounded-2xl p-3.5 sm:p-4 flex items-center gap-3 sm:gap-4 min-w-0">
          <div className="w-10 h-10 sm:w-12 sm:h-12 rounded-xl bg-sky-500/15 border border-sky-400/30 flex items-center justify-center shrink-0">
            <Calendar className="w-5 h-5 sm:w-6 sm:h-6 text-sky-400" />
          </div>
          <div className="min-w-0">
            <p className="font-mono-tabular text-xl sm:text-2xl font-bold text-white">
              {String(metrics.upcomingDraws).padStart(2, '0')}
            </p>
            <p className="text-[11px] sm:text-xs text-slate-400 leading-tight">
              Active & Upcoming Draws
            </p>
          </div>
        </div>

        <div className="betlink-card rounded-2xl p-3.5 sm:p-4 flex items-center gap-3 sm:gap-4 min-w-0">
          <div className="w-10 h-10 sm:w-12 sm:h-12 rounded-xl bg-emerald-500/15 border border-emerald-400/30 flex items-center justify-center shrink-0">
            <Users className="w-5 h-5 sm:w-6 sm:h-6 text-emerald-400" />
          </div>
          <div className="min-w-0">
            <p className="font-mono-tabular text-xl sm:text-2xl font-bold text-white">
              {metrics.eligibleEntrants.toLocaleString()}
            </p>
            <p className="text-[11px] sm:text-xs text-slate-400 leading-tight">
              Eligible Entrants · {metrics.totalEntrants.toLocaleString()} total
            </p>
          </div>
        </div>

        <div className="betlink-card rounded-2xl p-3.5 sm:p-4 flex items-center gap-3 sm:gap-4 min-w-0">
          <div className="w-10 h-10 sm:w-12 sm:h-12 rounded-xl bg-amber-500/15 betlink-gold-ring flex items-center justify-center shrink-0">
            <Trophy className="w-5 h-5 sm:w-6 sm:h-6 text-[#f6ca45]" />
          </div>
          <div className="min-w-0">
            <p className="font-mono-tabular text-xl sm:text-2xl font-bold text-white">
              {metrics.winnersRecorded}
            </p>
            <p className="text-[11px] sm:text-xs text-slate-400 leading-tight">
              Winners Approved
              {metrics.pendingApprovals > 0 ? ` · ${metrics.pendingApprovals} pending` : ''}
            </p>
          </div>
        </div>

        <div className="betlink-card rounded-2xl p-3.5 sm:p-4 flex items-center gap-3 sm:gap-4 min-w-0">
          <div className="w-10 h-10 sm:w-12 sm:h-12 rounded-xl bg-purple-500/15 border border-purple-400/30 flex items-center justify-center shrink-0">
            <Archive className="w-5 h-5 sm:w-6 sm:h-6 text-purple-400" />
          </div>
          <div className="min-w-0">
            <p className="font-mono-tabular text-xl sm:text-2xl font-bold text-white">
              {String(metrics.archivedDraws).padStart(2, '0')}
            </p>
            <p className="text-[11px] sm:text-xs text-slate-400 leading-tight">Archived Draws</p>
          </div>
        </div>
      </section>

      <section className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-stretch">
        <div
          className="lg:col-span-8 betlink-card betlink-gold-ring rounded-2xl overflow-hidden flex flex-col min-w-0"
          onMouseEnter={() => setSlidePaused(true)}
          onMouseLeave={() => setSlidePaused(false)}
        >
          <div className="px-3.5 sm:px-5 py-3 sm:py-3.5 border-b border-slate-800/80 bg-[#050C1D]/90 flex items-center justify-between gap-2.5 flex-wrap">
            <div className="flex items-center gap-2 sm:gap-2.5 flex-wrap min-w-0">
              <BrandLogo size="sm" />
              <span className="font-display text-[11px] sm:text-xs font-extrabold tracking-[0.14em] sm:tracking-[0.22em] text-gold-3d">
                LUCKY DRAW CAMPAIGN
              </span>
            </div>
          </div>

          {activeSlide ? (
            <>
              {activeBillboardUrl && (
                <button
                  type="button"
                  onClick={() => onViewDraw(activeSlide)}
                  aria-label={`Open draw details for ${activeSlide.title}`}
                  title={`${activeSlide.campaignCode} · ${activeSlide.title}`}
                  className="bg-slate-950 border-b border-slate-800/80 flex-1 flex items-center w-full text-left cursor-pointer hover:brightness-105 transition focus:outline-none focus-visible:ring-2 focus-visible:ring-amber-400"
                >
                  <SmartPoster
                    key={activeSlide.id}
                    src={activeBillboardUrl}
                    alt={activeSlide.title}
                    variant="hero"
                  />
                </button>
              )}

              <div className="px-3.5 sm:px-5 py-2.5 bg-[#050C1D]/90 flex items-center justify-center gap-1 flex-wrap">
                {slideshowDraws.map((item, idx) => (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => setSlideIndex(idx)}
                    aria-label={`Show draw ${item.title}`}
                    title={`${item.campaignCode} · ${item.title}`}
                    className="min-h-[32px] px-1 inline-flex items-center justify-center cursor-pointer"
                  >
                    <span
                      className={`h-2 rounded-full transition-all block ${
                        idx === safeSlideIndex
                          ? 'w-7 betlink-gold-dot'
                          : 'w-2.5 bg-slate-600 hover:bg-slate-400'
                      }`}
                    />
                  </button>
                ))}
              </div>
            </>
          ) : (
            <div className="p-6 flex-1 flex flex-col justify-center">
              <h2 className="font-display text-2xl sm:text-3xl font-extrabold text-white tracking-tight">
                Ready for Your Next Four-Month Campaign
              </h2>
              <p className="text-sm text-slate-300 mt-1.5 max-w-xl">
                Create a promotional draw with custom posters, multi-tier prizes, CSV/Excel
                entrant imports, and automated cycle scheduling.
              </p>
              {canCreate && (
                <button
                  type="button"
                  onClick={onCreateDraw}
                  className="mt-4 w-fit betlink-gold-btn inline-flex items-center gap-2 px-4 py-2 rounded-lg text-sm font-bold cursor-pointer"
                >
                  <Plus className="w-4 h-4" />
                  Create First Draw
                </button>
              )}
            </div>
          )}
        </div>

        <div className="lg:col-span-4 betlink-card rounded-2xl p-4 sm:p-5 flex flex-col justify-between min-w-0">
          <div>
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-amber-300 min-w-0">
                <Clock className="w-5 h-5 shrink-0" />
                <h3 className="font-display text-base font-bold text-white truncate">Next Draw</h3>
              </div>
              {countdownTarget && (
                <span className="text-[11px] font-mono-tabular text-sky-300 truncate max-w-[140px]">
                  {countdownTarget.campaignCode}
                </span>
              )}
            </div>

            <div className="mt-4 grid grid-cols-4 gap-1.5 sm:gap-2 text-center bg-slate-950/75 border border-sky-500/20 rounded-xl p-2.5 sm:p-3">
              <div>
                <p className="font-mono-tabular text-xl sm:text-2xl lg:text-lg xl:text-2xl font-bold text-white">{countdown.days}</p>
                <p className="text-[11px] text-slate-400">Days</p>
              </div>
              <div>
                <p className="font-mono-tabular text-xl sm:text-2xl lg:text-lg xl:text-2xl font-bold text-white">{countdown.hours}</p>
                <p className="text-[11px] text-slate-400">Hrs</p>
              </div>
              <div>
                <p className="font-mono-tabular text-xl sm:text-2xl lg:text-lg xl:text-2xl font-bold text-white">
                  {countdown.minutes}
                </p>
                <p className="text-[11px] text-slate-400">Min</p>
              </div>
              <div>
                <p className="font-mono-tabular text-xl sm:text-2xl lg:text-lg xl:text-2xl font-bold text-amber-300">
                  {countdown.seconds}
                </p>
                <p className="text-[11px] text-slate-400">Sec</p>
              </div>
            </div>

            {countdownTarget ? (
              <div className="mt-4 space-y-2 text-xs">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-slate-400 shrink-0">Campaign:</span>
                  <span className="font-semibold text-white truncate min-w-0 text-right">
                    {countdownTarget.title}
                  </span>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <span className="text-slate-400 shrink-0">Draw Type:</span>
                  <span className="px-2 py-0.5 rounded bg-amber-500/15 border border-amber-400/35 text-amber-300 font-semibold truncate max-w-[65%]">
                    {countdownTarget.drawType}
                  </span>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <span className="text-slate-400 shrink-0">Draw Date:</span>
                  <span className="font-mono-tabular font-semibold text-white min-w-0 text-right break-words">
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
            onClick={() => countdownTarget && onViewDraw(countdownTarget)}
            className="mt-4 w-full min-h-[42px] betlink-blue-btn rounded-lg py-2.5 px-4 text-xs font-bold flex items-center justify-center gap-1.5 disabled:opacity-40 cursor-pointer"
          >
            <span>View Details</span>
            <ArrowRight className="w-4 h-4" />
          </button>
        </div>
      </section>

      <section className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        <div className="lg:col-span-8 betlink-card rounded-2xl p-4 sm:p-5">
          <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
            <h3 className="font-display text-base font-bold text-white flex items-center gap-2">
              <Trophy className="w-4 h-4 text-amber-400 shrink-0" />
              <span>All Promotional Draws ({summary?.recentDraws.length ?? 0})</span>
            </h3>
            <button
              type="button"
              onClick={() => onNavigate('draws')}
              className="text-xs font-semibold text-sky-400 hover:text-sky-300 inline-flex items-center gap-1 cursor-pointer shrink-0"
            >
              <span>View All Draws ({draws.length || summary?.recentDraws.length || 0})</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>

          {!summary || summary.recentDraws.length === 0 ? (
            <div className="rounded-xl bg-slate-950/60 border border-slate-800/80 p-8 text-center">
              <p className="text-sm font-medium text-slate-300">
                {loading ? 'Loading recent draws...' : 'No promotional draws created yet.'}
              </p>
              <p className="text-xs text-slate-400 mt-1">
                Create your first draw campaign to manage entrants, prizes, and four-month cycles.
              </p>
            </div>
          ) : (
            <>
              <div className="md:hidden space-y-2.5">
                {summary.recentDraws.map((draw) => {
                  const badge = STATUS_BADGES[draw.status];
                  return (
                    <div
                      key={draw.id}
                      className="betlink-card-subtle rounded-xl p-3.5 space-y-2.5 text-xs"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <p className="font-semibold text-white truncate">{draw.title}</p>
                          <p className="text-[11px] font-mono-tabular text-sky-300 mt-0.5">
                            {draw.campaignCode} · <span className="text-slate-400 font-sans">{draw.drawType}</span>
                          </p>
                        </div>
                        <span
                          className={`px-2 py-0.5 rounded text-[11px] font-semibold shrink-0 ${badge.className}`}
                        >
                          {badge.label}
                        </span>
                      </div>

                      <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 rounded-lg bg-slate-950/70 border border-slate-800/80 p-2.5 text-[11px]">
                        <div className="min-w-0">
                          <span className="text-slate-400 block">Start</span>
                          <span className="font-mono-tabular text-slate-200">
                            {formatDate(draw.startDate)}
                          </span>
                        </div>
                        <div className="min-w-0 text-right sm:text-left">
                          <span className="text-slate-400 block">Closes</span>
                          <span className="font-mono-tabular text-slate-200">
                            {formatDate(draw.closeDate)}
                          </span>
                        </div>
                        <div className="min-w-0 col-span-2 sm:col-span-1 sm:text-right">
                          <span className="text-slate-400 block">Draw Date</span>
                          <span className="font-mono-tabular text-amber-300 break-words">
                            {formatDrawDateDisplay(
                              draw.drawDate,
                              draw.drawScheduleMode,
                              draw.drawWeekdays
                            )}
                          </span>
                        </div>
                      </div>

                      <button
                        type="button"
                        onClick={() => onViewDraw(draw)}
                        className="w-full min-h-[40px] betlink-blue-btn px-3 py-2 rounded-lg text-xs font-semibold cursor-pointer"
                      >
                        View
                      </button>
                    </div>
                  );
                })}
              </div>

              <div className="hidden md:block overflow-x-auto">
                <table className="w-full min-w-[640px] text-left border-collapse">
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
                    {summary.recentDraws.map((draw) => {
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
                              onClick={() => onViewDraw(draw)}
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
            </>
          )}
        </div>

        <div className="lg:col-span-4 betlink-card rounded-2xl p-4 sm:p-5 min-w-0">
          <h3 className="font-display text-base font-bold text-white mb-4">Quick Actions</h3>
          <div className="space-y-2.5">
            {canCreate && (
              <button
                type="button"
                onClick={onCreateDraw}
                className="w-full min-h-[42px] betlink-gold-btn rounded-lg py-2.5 px-4 text-sm font-bold flex items-center justify-center gap-2 cursor-pointer"
              >
                <Plus className="w-4 h-4" />
                <span>Create New Draw</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => onNavigate('entrants')}
              className="w-full min-h-[42px] betlink-blue-btn rounded-lg py-2.5 px-4 text-sm font-semibold flex items-center justify-center gap-2 cursor-pointer"
            >
              <Upload className="w-4 h-4" />
              <span>Import Entrants</span>
            </button>
            <button
              type="button"
              onClick={() => onNavigate('winners')}
              className="w-full min-h-[42px] betlink-blue-btn rounded-lg py-2.5 px-4 text-sm font-semibold flex items-center justify-center gap-2 cursor-pointer"
            >
              <Trophy className="w-4 h-4" />
              <span>Select Winner</span>
            </button>
            <button
              type="button"
              onClick={() => onNavigate('history')}
              className="w-full min-h-[42px] rounded-lg py-2.5 px-4 text-sm font-semibold bg-slate-900/90 hover:bg-slate-800 border border-slate-700 text-slate-200 flex items-center justify-center gap-2 cursor-pointer"
            >
              <Archive className="w-4 h-4" />
              <span>View Draw History</span>
            </button>
          </div>
        </div>
      </section>

      <section className="grid grid-cols-1 md:grid-cols-3 gap-5">
        <div className="betlink-card rounded-2xl p-4 sm:p-5 flex flex-col justify-between min-w-0">
          <div>
            <div className="flex items-center gap-2 mb-3">
              <CalendarClock className="w-4 h-4 text-amber-400 shrink-0" />
              <h3 className="font-display text-base font-bold text-white">Draw Cycle Overview</h3>
            </div>
            {nextDraw ? (
              <>
                <p className="text-sm font-semibold text-white text-center">
                  {nextDraw.cycleMonths}-Month Cycle
                </p>
                <p className="text-xs text-slate-400 text-center mt-0.5">
                  Next Cycle: {nextDraw.projectedNextCycle.cycleLabel}
                </p>
                <div className="mt-4 grid grid-cols-1 sm:grid-cols-3 md:grid-cols-1 xl:grid-cols-3 gap-2 text-center">
                  <div className="rounded-lg bg-slate-950/75 border border-emerald-500/35 p-2.5 min-w-0">
                    <p className="text-[11px] font-semibold text-emerald-300">Current</p>
                    <p className="text-xs font-mono-tabular text-white mt-0.5 break-words">
                      {nextDraw.cycleLabel}
                    </p>
                  </div>
                  <div className="rounded-lg bg-slate-950/75 border border-sky-500/40 p-2.5 min-w-0">
                    <p className="text-[11px] font-semibold text-sky-300">Next Cycle</p>
                    <p className="text-xs font-mono-tabular text-white mt-0.5 break-words">
                      {nextDraw.projectedNextCycle.cycleLabel}
                    </p>
                  </div>
                  <div className="rounded-lg bg-slate-950/75 border border-slate-700 p-2.5 min-w-0">
                    <p className="text-[11px] font-semibold text-slate-400">Draw Date</p>
                    <p className="text-xs font-mono-tabular text-slate-200 mt-0.5 break-words">
                      {formatDrawDateDisplay(
                        nextDraw.projectedNextCycle.drawDate,
                        nextDraw.drawScheduleMode,
                        nextDraw.drawWeekdays
                      )}
                    </p>
                  </div>
                </div>
              </>
            ) : (
              <p className="text-xs text-slate-400 py-4">
                Create a draw to activate automated four-month cycle tracking.
              </p>
            )}
          </div>
          {isAdmin && nextDraw && !nextDraw.nextCycleDraw && (
            <button
              type="button"
              onClick={() => onPreviewNextCycle(nextDraw)}
              className="mt-4 w-full min-h-[40px] rounded-lg py-2 px-3 bg-sky-950/80 hover:bg-sky-900/80 border border-sky-500/35 text-xs font-semibold text-sky-200 cursor-pointer"
            >
              Preview & Approve Next Cycle
            </button>
          )}
        </div>

        <div className="betlink-card rounded-2xl p-4 sm:p-5 flex flex-col justify-between min-w-0">
          <div>
            <div className="flex items-center gap-2 mb-3">
              <Trophy className="w-4 h-4 text-amber-400 shrink-0" />
              <h3 className="font-display text-base font-bold text-white">Latest Winner</h3>
            </div>
            {summary?.latestWinner ? (
              <div className="space-y-1.5 min-w-0">
                <p className="font-display text-lg font-bold text-white break-words">
                  {summary.latestWinner.winnerName}
                </p>
                <p className="text-xs text-amber-300 font-semibold break-words">
                  {summary.latestWinner.drawTitle} · {summary.latestWinner.prizeTitle}
                </p>
                <p className="font-mono-tabular text-xl font-extrabold text-white">
                  Won: {summary.latestWinner.prizeValue}
                </p>
                <p className="text-[11px] font-mono-tabular text-slate-400 truncate">
                  Receipt: {summary.latestWinner.auditReceiptHash.slice(0, 20)}…
                </p>
              </div>
            ) : (
              <p className="text-xs text-slate-400 py-4">
                No approved winners recorded yet. Run winner selection from Winner Management once
                entrants are imported.
              </p>
            )}
          </div>
          <button
            type="button"
            onClick={() => onNavigate('winners')}
            className="mt-4 w-full min-h-[40px] betlink-gold-btn rounded-lg py-2 px-3 text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer"
          >
            <span>View Winner Details</span>
            <ArrowRight className="w-3.5 h-3.5" />
          </button>
        </div>

        <div className="betlink-card rounded-2xl p-4 sm:p-5 flex flex-col justify-between min-w-0">
          <div>
            <div className="flex items-center gap-2 mb-3">
              <DatabaseBackup className="w-4 h-4 text-sky-400 shrink-0" />
              <h3 className="font-display text-base font-bold text-white">Reminders & Backups</h3>
            </div>
            <div className="space-y-2.5 text-xs">
              <div className="flex items-center justify-between gap-2">
                <span className="text-slate-400">Due Cycle Notifications</span>
                <button
                  type="button"
                  onClick={() => onNavigate('schedule')}
                  className="font-mono-tabular font-bold text-amber-300 hover:underline cursor-pointer shrink-0"
                >
                  {dueNotifications.length} due
                </button>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-slate-400">Pending Winner Approvals</span>
                <button
                  type="button"
                  onClick={() => onNavigate('winners')}
                  className="font-mono-tabular font-bold text-sky-300 hover:underline cursor-pointer shrink-0"
                >
                  {metrics.pendingApprovals} pending
                </button>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-slate-400 shrink-0">Last DB Backup</span>
                <span className="font-mono-tabular text-slate-200 text-right break-words">
                  {summary?.lastBackup ? formatDateTime(summary.lastBackup.createdAt) : 'None yet'}
                </span>
              </div>
            </div>
          </div>

          {isAdmin ? (
            <button
              type="button"
              disabled={creatingBackup}
              onClick={onCreateBackup}
              className="mt-4 w-full min-h-[40px] rounded-lg py-2 px-3 bg-slate-900 hover:bg-slate-800 border border-slate-700 text-xs font-semibold text-white cursor-pointer disabled:opacity-60"
            >
              {creatingBackup ? 'Creating Snapshot...' : 'Create Database Backup'}
            </button>
          ) : (
            <button
              type="button"
              onClick={() => onNavigate('schedule')}
              className="mt-4 w-full min-h-[40px] rounded-lg py-2 px-3 bg-slate-900 hover:bg-slate-800 border border-slate-700 text-xs font-semibold text-white cursor-pointer"
            >
              Open Draw Schedule
            </button>
          )}
        </div>
      </section>

    </div>
  );
}

const DRAW_FILTER_TABS: Array<{ id: 'all' | DrawStatus; label: string }> = [
  { id: 'all', label: 'All' },
  { id: 'active', label: 'Active' },
  { id: 'upcoming', label: 'Upcoming' },
  { id: 'draft', label: 'Draft' },
  { id: 'paused', label: 'Paused' },
  { id: 'completed', label: 'Completed' },
  { id: 'archived', label: 'Archived' },
];

interface DrawsListViewProps {
  draws: Draw[];
  userRole: UserRole;
  onCreateDraw: () => void;
  onViewDraw: (draw: Draw) => void;
  onEditDraw?: (draw: Draw) => void;
  onTransition?: (id: string, action: 'publish' | 'pause' | 'complete' | 'archive') => Promise<void>;
  onPreviewNextCycle?: (draw: Draw) => void;
}

function getAdminDrawEntryBadge(promo: Draw): { label: string; value: string } {
  if (promo.entryPoints && promo.entryPoints > 0) {
    return { label: 'Entry Points', value: `${promo.entryPoints} pts` };
  }
  if (promo.ticketPrice) {
    return { label: 'Ticket Price', value: promo.ticketPrice };
  }
  if (/free/i.test(promo.description)) {
    return { label: 'Ticket Price', value: 'Free' };
  }
  if (/loyalty|points/i.test(`${promo.title} ${promo.description}`)) {
    const pts =
      promo.campaignCode === 'BL-DPD-003'
        ? '2x Pts'
        : promo.campaignCode === 'BL-RPC-005'
          ? '50 pts'
          : '25 pts';
    return { label: 'Entry Points', value: pts };
  }
  const price =
    promo.drawType === 'VIP Cash Draw'
      ? 'R50.00'
      : promo.campaignCode === 'BL-HHS-004'
        ? 'R20.00'
        : 'R10.00';
  return { label: 'Ticket Price', value: price };
}

export function DrawsListView({
  draws,
  userRole,
  onCreateDraw,
  onViewDraw,
}: DrawsListViewProps) {
  const [statusFilter, setStatusFilter] = useState<'all' | DrawStatus>('all');
  const [search, setSearch] = useState('');
  const [rulesModalDraw, setRulesModalDraw] = useState<Draw | null>(null);
  const canCreate = canEditRole(userRole);

  const filtered = draws.filter((draw) => {
    if (statusFilter !== 'all' && draw.status !== statusFilter) return false;
    if (search.trim()) {
      const q = search.trim().toLowerCase();
      return (
        draw.title.toLowerCase().includes(q) ||
        draw.campaignCode.toLowerCase().includes(q) ||
        draw.drawType.toLowerCase().includes(q)
      );
    }
    return true;
  });

  const countByStatus = (tabId: 'all' | DrawStatus) =>
    tabId === 'all' ? draws.length : draws.filter((d) => d.status === tabId).length;

  return (
    <div className="space-y-4">
      <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-3">
        <div className="flex items-center gap-1 p-1 rounded-xl bg-slate-950/80 border border-slate-800 overflow-x-auto max-w-full">
          {DRAW_FILTER_TABS.map((tab) => {
            const count = countByStatus(tab.id);
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setStatusFilter(tab.id)}
                className={`min-h-[38px] px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap shrink-0 inline-flex items-center gap-1.5 cursor-pointer ${
                  statusFilter === tab.id ? 'bg-sky-600 text-white' : 'text-slate-400 hover:text-white'
                }`}
              >
                <span>{tab.id === 'all' ? 'All Draws' : tab.label}</span>
                {count > 0 && (
                  <span
                    className={`font-mono-tabular text-[10px] px-1.5 py-0.5 rounded ${
                      statusFilter === tab.id
                        ? 'bg-sky-900/80 text-white'
                        : 'bg-slate-800 text-slate-300'
                    }`}
                  >
                    {count}
                  </span>
                )}
              </button>
            );
          })}
        </div>

        <div className="w-full xl:w-auto flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5">
          <div className="relative flex-1 min-w-0 xl:w-64">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search title or code..."
              className="w-full min-h-[40px] rounded-lg bg-slate-950/80 border border-slate-700/80 pl-9 pr-3 py-2 text-xs text-white placeholder:text-slate-500 focus:outline-none focus:border-sky-400"
            />
          </div>
          {canCreate && (
            <button
              type="button"
              onClick={onCreateDraw}
              className="min-h-[40px] betlink-gold-btn px-4 py-2 rounded-lg text-xs font-bold inline-flex items-center justify-center gap-1.5 whitespace-nowrap cursor-pointer shrink-0"
            >
              <Plus className="w-4 h-4" />
              New Draw
            </button>
          )}
        </div>
      </div>

      {filtered.length === 0 ? (
        <div className="betlink-card rounded-2xl p-10 text-center space-y-2">
          <Trophy className="w-10 h-10 text-slate-600 mx-auto" />
          <h2 className="font-display text-lg font-bold text-white">
            No Draws Match Your Current Filter
          </h2>
          {canCreate && draws.length === 0 && (
            <button
              type="button"
              onClick={onCreateDraw}
              className="mt-4 betlink-gold-btn px-4 py-2 rounded-lg text-xs font-bold cursor-pointer"
            >
              Create Promotional Draw
            </button>
          )}
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-5">
          {filtered.map((promo) => {
            const badge = STATUS_BADGES[promo.status];
            const isActive = promo.status === 'active';
            const entryBadge = getAdminDrawEntryBadge(promo);
            return (
              <article
                key={promo.id}
                onClick={() => onViewDraw(promo)}
                className={`betlink-card rounded-2xl overflow-hidden flex flex-col cursor-pointer hover:border-sky-400/60 transition-all ${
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
                    <span className={`px-2.5 py-0.5 rounded-md text-xs font-semibold ${badge.className}`}>
                      {badge.label}
                    </span>
                    <span className="px-2 py-0.5 rounded-md text-xs font-mono-tabular bg-slate-950/90 text-sky-300 border border-slate-700/70">
                      {promo.campaignCode}
                    </span>
                  </div>
                </div>

                <div className="p-4 flex-1 flex flex-col justify-between gap-3">
                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 text-[11px] sm:text-xs rounded-xl bg-slate-950/70 border border-slate-800/80 p-2.5 sm:p-3">
                    <div className="min-w-0 col-span-2 sm:col-span-1">
                      <span className="text-slate-400 block">Selected Day</span>
                      <span className="text-amber-300 font-mono-tabular font-semibold break-words">
                        {formatDrawDateDisplay(
                          promo.drawDate,
                          promo.drawScheduleMode,
                          promo.drawWeekdays
                        )}
                      </span>
                    </div>
                    <div className="min-w-0">
                      <span className="text-slate-400 block">Cycle Closes</span>
                      <span className="text-slate-100 font-mono-tabular font-semibold break-words">
                        {formatDate(promo.closeDate)}
                      </span>
                    </div>
                    <div className="min-w-0 text-right">
                      <span className="text-slate-400 block">{entryBadge.label}</span>
                      <span className="text-emerald-300 font-mono-tabular font-semibold break-words">
                        {entryBadge.value}
                      </span>
                    </div>
                  </div>

                  <div className="pt-2 border-t border-slate-800/80 flex items-center justify-between gap-2">
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        setRulesModalDraw(promo);
                      }}
                      className="min-h-[36px] inline-flex items-center gap-1.5 text-xs font-semibold text-sky-300 hover:text-sky-200 cursor-pointer"
                    >
                      <FileText className="w-3.5 h-3.5" />
                      <span>Official Rules</span>
                    </button>
                    <span className="text-[11px] font-mono-tabular text-slate-400">
                      {promo.eligibleEntrants}/{promo.totalEntrants} entrants
                    </span>
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}

      {rulesModalDraw && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-black/75 backdrop-blur-xs overflow-y-auto">
          <div className="w-full max-w-lg max-h-[92dvh] overflow-y-auto betlink-card rounded-2xl p-4 sm:p-6 space-y-4 my-auto">
            <div className="flex items-start justify-between gap-4 border-b border-slate-800 pb-3">
              <div className="min-w-0">
                <p className="text-xs font-mono-tabular text-sky-300">
                  {rulesModalDraw.campaignCode}
                </p>
                <h3 className="font-display text-lg font-bold text-white break-words">
                  {rulesModalDraw.title} · Official Rules
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setRulesModalDraw(null)}
                aria-label="Close rules dialog"
                className="shrink-0 min-h-[40px] min-w-[40px] inline-flex items-center justify-center rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 cursor-pointer"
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
                className="min-h-[40px] px-4 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs font-semibold text-white cursor-pointer"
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

interface ScheduleViewProps {
  draws: Draw[];
  notifications: CycleNotification[];
  userRole: UserRole;
  onPreviewNextCycle: (draw: Draw) => void;
  onDismissNotification: (id: string) => Promise<void>;
}

export function ScheduleView({
  draws,
  notifications,
  userRole,
  onPreviewNextCycle,
  onDismissNotification,
}: ScheduleViewProps) {
  const isAdmin = isAdminRole(userRole);
  const drawMap = new Map(draws.map((d) => [d.id, d]));
  const activeNotes = notifications.filter(
    (n) => n.status === 'due' || n.status === 'previewed' || n.status === 'upcoming'
  );

  return (
    <div className="space-y-6">
      <section className="betlink-card rounded-2xl p-4 sm:p-5">
        <div className="flex items-center justify-between gap-4 mb-4">
          <div className="flex items-start sm:items-center gap-2.5 min-w-0">
            <BellRing className="w-5 h-5 text-amber-400 shrink-0 mt-0.5 sm:mt-0" />
            <div className="min-w-0">
              <h3 className="font-display text-base font-bold text-white">
                Four-Month Cycle Reminders & Approval Queue
              </h3>
              <p className="text-xs text-slate-400">
                Administrators are notified when a cycle closes or enters its reminder window.
                Preview and approve before publication.
              </p>
            </div>
          </div>
        </div>

        {activeNotes.length === 0 ? (
          <div className="rounded-xl bg-slate-950/60 border border-slate-800 p-6 text-center text-xs text-slate-400">
            All scheduled campaigns are up to date with no pending cycle reminders.
          </div>
        ) : (
          <div className="space-y-3">
            {activeNotes.map((note) => {
              const sourceDraw = drawMap.get(note.sourceDrawId);
              const isDue = note.status === 'due' || note.status === 'previewed';
              return (
                <div
                  key={note.id}
                  className="betlink-card-subtle rounded-xl p-4 flex flex-col md:flex-row md:items-center justify-between gap-4"
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span
                        className={`px-2 py-0.5 rounded text-[11px] font-semibold ${
                          isDue
                            ? 'bg-amber-950/90 text-amber-300 border border-amber-500/45'
                            : 'bg-sky-950/90 text-sky-300 border border-sky-500/40'
                        }`}
                      >
                        {note.status === 'due'
                          ? 'Due for Next Cycle'
                          : note.status === 'previewed'
                            ? 'Previewed · Awaiting Approval'
                            : 'Upcoming Cycle'}
                      </span>
                      <span className="font-mono-tabular text-xs text-slate-400">
                        {note.sourceCampaignCode}
                      </span>
                    </div>
                    <p className="text-sm font-semibold text-white mt-1.5 break-words">
                      {note.sourceDrawTitle} → Next Cycle: {note.nextCycleLabel}
                    </p>
                    <p className="text-xs font-mono-tabular text-slate-300 mt-0.5 break-words">
                      Projected Start: {formatDate(note.nextCycleStart)} · Close:{' '}
                      {formatDate(note.nextCycleClose)} · Draw: {formatDate(note.nextCycleDraw)}
                    </p>
                  </div>

                  {isAdmin && sourceDraw && (
                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={() => onPreviewNextCycle(sourceDraw)}
                        className="min-h-[40px] betlink-gold-btn px-3.5 py-2 rounded-lg text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
                      >
                        <CalendarCheck2 className="w-4 h-4" />
                        Preview & Approve
                      </button>
                      <button
                        type="button"
                        onClick={() => onDismissNotification(note.id)}
                        title="Dismiss reminder"
                        aria-label="Dismiss reminder"
                        className="min-h-[40px] min-w-[40px] inline-flex items-center justify-center rounded-lg bg-slate-900 hover:bg-slate-800 border border-slate-700 text-slate-400 hover:text-slate-200 cursor-pointer"
                      >
                        <CircleX className="w-4 h-4" />
                      </button>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </section>

      <section className="betlink-card rounded-2xl p-4 sm:p-5">
        <div className="flex items-center gap-2 mb-4">
          <CalendarClock className="w-5 h-5 text-sky-400 shrink-0" />
          <h3 className="font-display text-base font-bold text-white">
            Campaign Cycle Schedules ({draws.length})
          </h3>
        </div>

        {draws.length === 0 ? (
          <div className="py-10 text-center text-xs text-slate-400">No draws scheduled yet.</div>
        ) : (
          <div className="space-y-3">
            {draws.map((draw) => {
              const badge = STATUS_BADGES[draw.status];
              return (
                <div
                  key={draw.id}
                  className="betlink-card-subtle rounded-xl p-4 grid grid-cols-1 lg:grid-cols-12 gap-4 items-center"
                >
                  <div className="lg:col-span-4 min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="font-mono-tabular text-xs text-sky-300">
                        {draw.campaignCode}
                      </span>
                      <span
                        className={`px-2 py-0.5 rounded text-[11px] font-semibold ${badge.className}`}
                      >
                        {badge.label}
                      </span>
                    </div>
                    <p className="text-sm font-semibold text-white mt-1 break-words">{draw.title}</p>
                    <p className="text-xs text-slate-400">
                      Every {draw.cycleMonths} months · Cycle #{draw.cycleIndex}
                    </p>
                  </div>

                  <div className="lg:col-span-5 grid grid-cols-1 sm:grid-cols-2 gap-2.5 sm:gap-3 text-xs min-w-0">
                    <div className="rounded-lg bg-slate-950/75 border border-slate-800 p-2.5 min-w-0">
                      <p className="text-[11px] text-slate-400">Current Window</p>
                      <p className="font-semibold text-white mt-0.5">{draw.cycleLabel}</p>
                      <p className="font-mono-tabular text-[11px] text-slate-300 mt-0.5 break-words">
                        Draw:{' '}
                        {formatDrawDateDisplay(
                          draw.drawDate,
                          draw.drawScheduleMode,
                          draw.drawWeekdays
                        )}
                      </p>
                    </div>
                    <div className="rounded-lg bg-slate-950/75 border border-sky-500/25 p-2.5 min-w-0">
                      <p className="text-[11px] text-sky-300">Next Projected Cycle</p>
                      <p className="font-semibold text-white mt-0.5">
                        {draw.projectedNextCycle.cycleLabel}
                      </p>
                      <p className="font-mono-tabular text-[11px] text-amber-300 mt-0.5 break-words">
                        Draw:{' '}
                        {formatDrawDateDisplay(
                          draw.projectedNextCycle.drawDate,
                          draw.drawScheduleMode,
                          draw.drawWeekdays
                        )}
                      </p>
                    </div>
                  </div>

                  <div className="lg:col-span-3 flex lg:justify-end">
                    {draw.nextCycleDraw ? (
                      <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-300">
                        <CircleCheck className="w-4 h-4 shrink-0" />
                        Next Cycle Scheduled ({draw.nextCycleDraw.cycleLabel})
                      </span>
                    ) : isAdmin ? (
                      <button
                        type="button"
                        onClick={() => onPreviewNextCycle(draw)}
                        className="w-full sm:w-auto min-h-[40px] betlink-blue-btn px-3.5 py-2 rounded-lg text-xs font-semibold cursor-pointer"
                      >
                        Preview & Approve Cycle {draw.cycleIndex + 1}
                      </button>
                    ) : (
                      <span className="text-xs text-slate-400">Awaiting schedule approval</span>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}

interface EntrantsViewProps {
  draws: Draw[];
  userRole: UserRole;
  onRefreshDashboard: () => Promise<void> | void;
}

export function EntrantsView({ draws, userRole, onRefreshDashboard }: EntrantsViewProps) {
  const [selectedDrawId, setSelectedDrawId] = useState<string>(() => draws[0]?.id || '');
  const [entrants, setEntrants] = useState<Entrant[]>([]);
  const [batches, setBatches] = useState<ImportBatch[]>([]);
  const [summary, setSummary] = useState({ totalCount: 0, eligibleCount: 0, eligibleTickets: 0 });
  const [loading, setLoading] = useState(false);
  const [search, setSearch] = useState('');
  const [eligibleFilter, setEligibleFilter] = useState<'all' | 'true' | 'false'>('all');
  const [importing, setImporting] = useState(false);
  const [importResult, setImportResult] = useState<{
    importedRows: number;
    skippedRows: number;
    errors: string[];
  } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [showAddForm, setShowAddForm] = useState(false);
  const [extRef, setExtRef] = useState('');
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [tickets, setTickets] = useState(1);
  const [savingEntrant, setSavingEntrant] = useState(false);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [reevaluating, setReevaluating] = useState(false);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  const isAdmin = isAdminRole(userRole);
  const canEdit = canEditRole(userRole);
  const selectedDraw = draws.find((d) => d.id === selectedDrawId) || null;
  const isLocked = selectedDraw
    ? ['completed', 'archived'].includes(selectedDraw.status)
    : false;
  const canBatchDelete = isAdmin && !isLocked;

  useEffect(() => {
    if (!selectedDrawId && draws.length > 0) {
      setSelectedDrawId(draws[0].id);
    }
  }, [draws, selectedDrawId]);

  const loadEntrants = useCallback(async () => {
    if (!selectedDrawId) return;
    setLoading(true);
    setError(null);
    try {
      const qs = new URLSearchParams();
      if (eligibleFilter !== 'all') qs.set('eligible', eligibleFilter);
      if (search.trim()) qs.set('q', search.trim());
      const res = await api.get<{
        summary: { totalCount: number; eligibleCount: number; eligibleTickets: number };
        entrants: Entrant[];
        importBatches: ImportBatch[];
      }>(`/api/draws/${selectedDrawId}/entrants?${qs.toString()}`);
      setSummary(res.summary);
      setEntrants(res.entrants);
      setBatches(res.importBatches);
      const validIds = new Set(res.entrants.map((item) => item.id));
      setSelectedIds((prev) => prev.filter((id) => validIds.has(id)));
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Failed to load entrants');
    } finally {
      setLoading(false);
    }
  }, [selectedDrawId, eligibleFilter, search]);

  useEffect(() => {
    loadEntrants();
  }, [loadEntrants]);

  async function handleFileImport(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || !selectedDrawId) return;
    setError(null);
    setImportResult(null);
    setImporting(true);
    try {
      const fd = new FormData();
      fd.append('file', file);
      const res = await api.upload<{
        importedRows: number;
        skippedRows: number;
        errors: string[];
      }>(`/api/draws/${selectedDrawId}/entrants/import`, fd);
      setImportResult(res);
      await loadEntrants();
      onRefreshDashboard();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Import failed');
    } finally {
      setImporting(false);
    }
  }

  async function handleAddEntrant(e: FormEvent) {
    e.preventDefault();
    if (!selectedDrawId) return;
    setError(null);
    setSavingEntrant(true);
    try {
      await api.post(`/api/draws/${selectedDrawId}/entrants`, {
        externalRef: extRef.trim(),
        fullName: fullName.trim(),
        email: email.trim(),
        phone: phone.trim(),
        ticketCount: Number(tickets) || 1,
        eligible: true,
      });
      setExtRef('');
      setFullName('');
      setEmail('');
      setPhone('');
      setTickets(1);
      setShowAddForm(false);
      await loadEntrants();
      onRefreshDashboard();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Failed to add entrant');
    } finally {
      setSavingEntrant(false);
    }
  }

  async function handleToggleEligibility(entrant: Entrant) {
    setError(null);
    setSuccessMsg(null);
    try {
      await api.patch(`/api/entrants/${entrant.id}/eligibility`, {
        eligible: !entrant.eligible,
        reason: entrant.eligible ? 'Excluded by administrator review' : '',
      });
      await loadEntrants();
      onRefreshDashboard();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Failed to update eligibility');
    }
  }

  function toggleRow(id: string) {
    setConfirmDelete(false);
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    );
  }

  function toggleSelectAll() {
    setConfirmDelete(false);
    if (entrants.length === 0) return;
    if (entrants.every((item) => selectedIds.includes(item.id))) {
      const visible = new Set(entrants.map((item) => item.id));
      setSelectedIds((prev) => prev.filter((id) => !visible.has(id)));
    } else {
      const merged = new Set([...selectedIds, ...entrants.map((item) => item.id)]);
      setSelectedIds([...merged]);
    }
  }

  async function handleBatchDelete() {
    if (!selectedDrawId || selectedIds.length === 0) return;
    setError(null);
    setSuccessMsg(null);
    setDeleting(true);
    try {
      const res = await api.post<{ deletedCount: number }>(
        `/api/draws/${selectedDrawId}/entrants/batch-delete`,
        { entrantIds: selectedIds }
      );
      setSelectedIds([]);
      setConfirmDelete(false);
      setSuccessMsg(`Deleted ${res.deletedCount} selected entrant(s).`);
      await loadEntrants();
      onRefreshDashboard();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Failed to delete selected entrants');
    } finally {
      setDeleting(false);
    }
  }

  async function handleReevaluateRules() {
    if (!selectedDrawId) return;
    setError(null);
    setSuccessMsg(null);
    setReevaluating(true);
    try {
      const res = await api.post<{ updatedCount: number; ineligibleCount: number; totalChecked: number }>(
        `/api/draws/${selectedDrawId}/entrants/reevaluate`,
        {}
      );
      setSuccessMsg(
        `Rule evaluation complete (${res.totalChecked} checked): ${res.updatedCount} updated, ${res.ineligibleCount} ineligible.`
      );
      await loadEntrants();
      onRefreshDashboard();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Failed to re-evaluate eligibility rules');
    } finally {
      setReevaluating(false);
    }
  }

  if (draws.length === 0) {
    return (
      <div className="betlink-card rounded-2xl p-10 text-center">
        <p className="text-sm font-medium text-slate-200">
          Create a draw campaign first before importing entrants.
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-5">
      <div className="betlink-card rounded-2xl p-4 sm:p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="flex-1 min-w-0 w-full lg:max-w-md">
          <label className="block text-xs font-medium text-slate-400 mb-1.5">
            Select Draw Campaign
          </label>
          <select
            value={selectedDrawId}
            onChange={(e) => {
              setSelectedDrawId(e.target.value);
              setImportResult(null);
              setSelectedIds([]);
              setConfirmDelete(false);
              setSuccessMsg(null);
            }}
            className="w-full min-h-[40px] rounded-lg bg-slate-950/80 border border-slate-700/80 px-3.5 py-2 text-sm text-white focus:outline-none focus:border-sky-400"
          >
            {draws.map((draw) => (
              <option key={draw.id} value={draw.id}>
                {draw.campaignCode} — {draw.title} ({draw.status})
              </option>
            ))}
          </select>
        </div>

        <div className="grid grid-cols-1 min-[360px]:grid-cols-2 sm:grid-cols-3 gap-2 sm:gap-3">
          <div className="betlink-card-subtle rounded-xl px-2.5 sm:px-4 py-2.5 text-center">
            <p className="font-mono-tabular text-base sm:text-lg font-bold text-white">{summary.totalCount}</p>
            <p className="text-[11px] text-slate-400">Total Entrants</p>
          </div>
          <div className="betlink-card-subtle rounded-xl px-2.5 sm:px-4 py-2.5 text-center">
            <p className="font-mono-tabular text-base sm:text-lg font-bold text-emerald-300">
              {summary.eligibleCount}
            </p>
            <p className="text-[11px] text-slate-400">Eligible</p>
          </div>
          <div className="min-[360px]:col-span-2 sm:col-span-1 betlink-card-subtle rounded-xl px-2.5 sm:px-4 py-2.5 text-center">
            <p className="font-mono-tabular text-base sm:text-lg font-bold text-amber-300">
              {summary.eligibleTickets}
            </p>
            <p className="text-[11px] text-slate-400">Eligible Tickets</p>
          </div>
        </div>
      </div>

      {error && (
        <div
          role="alert"
          className="rounded-xl bg-red-950/80 border border-red-500/40 px-4 py-3 text-sm text-red-200"
        >
          {error}
        </div>
      )}

      {successMsg && (
        <div className="rounded-xl bg-emerald-950/75 border border-emerald-500/40 px-4 py-3 text-sm text-emerald-200">
          {successMsg}
        </div>
      )}

      {importResult && (
        <div className="rounded-xl bg-sky-950/60 border border-sky-500/40 p-4 text-xs text-slate-200">
          <p className="font-semibold text-white">
            Import Complete: {importResult.importedRows} imported · {importResult.skippedRows} skipped
          </p>
          {importResult.errors.length > 0 && (
            <ul className="mt-2 list-disc list-inside text-amber-300 space-y-0.5">
              {importResult.errors.map((err, idx) => (
                <li key={idx}>{err}</li>
              ))}
            </ul>
          )}
        </div>
      )}

      <div className="betlink-card rounded-2xl p-4 sm:p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2.5">
            {canEdit && !isLocked && (
              <>
                <label className="min-h-[40px] betlink-gold-btn inline-flex items-center gap-2 px-4 py-2 rounded-lg text-xs font-bold cursor-pointer">
                  <Upload className="w-4 h-4" />
                  <span>{importing ? 'Importing...' : 'Import CSV / Excel (.xlsx)'}</span>
                  <input
                    type="file"
                    accept=".csv,.xlsx,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
                    onChange={handleFileImport}
                    disabled={importing}
                    className="hidden"
                  />
                </label>

                <button
                  type="button"
                  onClick={() => setShowAddForm((prev) => !prev)}
                  className="min-h-[40px] betlink-blue-btn inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-semibold cursor-pointer"
                >
                  <Plus className="w-4 h-4" />
                  Add Entrant
                </button>

                <button
                  type="button"
                  disabled={reevaluating}
                  onClick={handleReevaluateRules}
                  className="min-h-[40px] inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-slate-900 hover:bg-slate-800 border border-sky-500/35 text-xs font-semibold text-sky-300 cursor-pointer disabled:opacity-60"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${reevaluating ? 'animate-spin' : ''}`} />
                  <span>{reevaluating ? 'Evaluating...' : 'Re-evaluate Rules'}</span>
                </button>
              </>
            )}

            <button
              type="button"
              onClick={() =>
                downloadFile('/api/entrants/sample-template', 'drawmaster_entrants_template.csv')
              }
              className="min-h-[40px] inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-slate-900 hover:bg-slate-800 border border-slate-700 text-xs font-semibold text-slate-200 cursor-pointer"
            >
              <FileSpreadsheet className="w-4 h-4 text-emerald-400" />
              CSV Template
            </button>

            <button
              type="button"
              onClick={() =>
                downloadFile(
                  `/api/draws/${selectedDrawId}/entrants/export`,
                  `draw_${selectedDrawId}_entrants.csv`
                )
              }
              className="min-h-[40px] inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-slate-900 hover:bg-slate-800 border border-slate-700 text-xs font-semibold text-slate-200 cursor-pointer"
            >
              <Download className="w-4 h-4 text-sky-400" />
              Export CSV
            </button>

            {canBatchDelete &&
              selectedIds.length > 0 &&
              (confirmDelete ? (
                <div className="inline-flex flex-wrap items-center gap-2 rounded-lg bg-red-950/80 border border-red-500/50 px-3 py-1.5 text-xs">
                  <span className="font-semibold text-red-200">
                    Delete {selectedIds.length} entrant{selectedIds.length === 1 ? '' : 's'}?
                  </span>
                  <button
                    type="button"
                    disabled={deleting}
                    onClick={handleBatchDelete}
                    className="min-h-[36px] px-2.5 py-1 rounded bg-red-600 hover:bg-red-500 text-white font-bold cursor-pointer disabled:opacity-60"
                  >
                    {deleting ? 'Deleting...' : 'Confirm'}
                  </button>
                  <button
                    type="button"
                    disabled={deleting}
                    onClick={() => setConfirmDelete(false)}
                    className="min-h-[36px] px-2.5 py-1 rounded bg-slate-800 hover:bg-slate-700 text-slate-200 font-semibold cursor-pointer"
                  >
                    Cancel
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => setConfirmDelete(true)}
                  className="min-h-[40px] inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-red-950/75 hover:bg-red-900/80 border border-red-500/45 text-xs font-semibold text-red-200 cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5 text-red-400" />
                  <span>Delete Selected ({selectedIds.length})</span>
                </button>
              ))}
          </div>

          <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2 w-full lg:w-auto">
            <select
              value={eligibleFilter}
              onChange={(e) => setEligibleFilter(e.target.value as 'all' | 'true' | 'false')}
              className="w-full sm:w-auto min-h-[40px] rounded-lg bg-slate-950/80 border border-slate-700/80 px-3 py-2 text-xs text-white"
            >
              <option value="all">All Entrants</option>
              <option value="true">Eligible Only</option>
              <option value="false">Ineligible Only</option>
            </select>
            <div className="relative w-full sm:w-48">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search ref or name..."
                className="w-full min-h-[40px] rounded-lg bg-slate-950/80 border border-slate-700/80 pl-8 pr-3 py-2 text-xs text-white"
              />
            </div>
          </div>
        </div>

        {showAddForm && canEdit && !isLocked && (
          <form
            onSubmit={handleAddEntrant}
            className="rounded-xl bg-slate-950/80 border border-sky-500/30 p-4 grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-6 gap-3 items-end"
          >
            <div>
              <label className="block text-[11px] text-slate-400 mb-1">Ticket / Ref ID</label>
              <input
                type="text"
                required
                value={extRef}
                onChange={(e) => setExtRef(e.target.value)}
                placeholder="TKT-9001"
                className="w-full min-h-[38px] rounded bg-slate-900 border border-slate-700 px-2.5 py-1.5 text-xs text-white"
              />
            </div>
            <div className="xl:col-span-2">
              <label className="block text-[11px] text-slate-400 mb-1">Full Name</label>
              <input
                type="text"
                required
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                placeholder="Entrant full name"
                className="w-full min-h-[38px] rounded bg-slate-900 border border-slate-700 px-2.5 py-1.5 text-xs text-white"
              />
            </div>
            <div>
              <label className="block text-[11px] text-slate-400 mb-1">Email</label>
              <input
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="optional@email.com"
                className="w-full min-h-[38px] rounded bg-slate-900 border border-slate-700 px-2.5 py-1.5 text-xs text-white"
              />
            </div>
            <div>
              <label className="block text-[11px] text-slate-400 mb-1">Tickets</label>
              <input
                type="number"
                min={1}
                value={tickets}
                onChange={(e) => setTickets(Math.max(1, Number(e.target.value) || 1))}
                className="w-full min-h-[38px] rounded bg-slate-900 border border-slate-700 px-2.5 py-1.5 text-xs text-white font-mono-tabular"
              />
            </div>
            <button
              type="submit"
              disabled={savingEntrant}
              className="sm:col-span-2 xl:col-span-1 min-h-[40px] betlink-gold-btn px-3 py-1.5 rounded text-xs font-bold cursor-pointer"
            >
              {savingEntrant ? 'Saving...' : 'Save Entrant'}
            </button>
          </form>
        )}

        {loading ? (
          <div className="py-10 text-center text-xs text-slate-400">Loading entrants...</div>
        ) : entrants.length === 0 ? (
          <div className="py-10 text-center text-xs text-slate-400">
            No entrants recorded for this draw yet. Upload a CSV/Excel file or add an entrant
            manually.
          </div>
        ) : (
          <>
            <div className="md:hidden space-y-2.5">
              {canBatchDelete && (
                <label className="flex items-center gap-2 px-3 py-2 rounded-lg bg-slate-950/70 border border-slate-800 text-xs text-slate-300 cursor-pointer">
                  <input
                    type="checkbox"
                    aria-label="Select all visible entrants"
                    checked={
                      entrants.length > 0 && entrants.every((item) => selectedIds.includes(item.id))
                    }
                    onChange={toggleSelectAll}
                    className="rounded border-slate-600 bg-slate-900 text-sky-500 cursor-pointer"
                  />
                  <span>Select all visible ({entrants.length})</span>
                </label>
              )}
              {entrants.map((entry) => {
                const checked = selectedIds.includes(entry.id);
                return (
                  <div
                    key={entry.id}
                    className={`rounded-xl p-3.5 space-y-2 text-xs border ${
                      checked
                        ? 'bg-sky-950/35 border-sky-500/40'
                        : 'betlink-card-subtle border-slate-800/80'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex items-start gap-2.5 min-w-0">
                        {canBatchDelete && (
                          <input
                            type="checkbox"
                            aria-label={`Select entrant ${entry.externalRef}`}
                            checked={checked}
                            onChange={() => toggleRow(entry.id)}
                            className="mt-0.5 rounded border-slate-600 bg-slate-900 text-sky-500 cursor-pointer shrink-0"
                          />
                        )}
                        <div className="min-w-0">
                          <p className="font-semibold text-white truncate">{entry.fullName}</p>
                          <p className="font-mono-tabular text-[11px] text-sky-300">
                            {entry.externalRef}
                          </p>
                        </div>
                      </div>
                      <span className="font-mono-tabular text-amber-300 font-bold shrink-0">
                        {entry.ticketCount} {entry.ticketCount === 1 ? 'ticket' : 'tickets'}
                      </span>
                    </div>

                    <p className="text-[11px] text-slate-400 break-words">
                      {[entry.email, entry.phone].filter(Boolean).join(' · ') || 'No contact info'}
                    </p>

                    <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-800/80">
                      <div className="min-w-0">
                        {entry.eligible ? (
                          <span className="inline-flex items-center gap-1 text-emerald-300 font-semibold">
                            <CircleCheck className="w-3.5 h-3.5" />
                            Eligible
                          </span>
                        ) : (
                          <div>
                            <span className="inline-flex items-center gap-1 text-red-300 font-semibold">
                              <CircleX className="w-3.5 h-3.5" />
                              Ineligible
                            </span>
                            {entry.ineligibilityReason && (
                              <p className="text-[11px] text-slate-400 mt-0.5">
                                {entry.ineligibilityReason}
                              </p>
                            )}
                          </div>
                        )}
                      </div>

                      {canEdit && !isLocked ? (
                        <button
                          type="button"
                          onClick={() => handleToggleEligibility(entry)}
                          className="min-h-[38px] px-3 py-1.5 rounded bg-slate-800 hover:bg-slate-700 text-[11px] font-semibold text-slate-200 cursor-pointer shrink-0"
                        >
                          {entry.eligible ? 'Exclude' : 'Restore'}
                        </button>
                      ) : (
                        <span className="text-[11px] text-slate-500 shrink-0">Locked</span>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>

            <div className="hidden md:block overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-800 text-[11px] font-semibold text-slate-400">
                    {canBatchDelete && (
                      <th className="py-2.5 pr-3 w-8">
                        <input
                          type="checkbox"
                          aria-label="Select all visible entrants"
                          checked={
                            entrants.length > 0 &&
                            entrants.every((item) => selectedIds.includes(item.id))
                          }
                          onChange={toggleSelectAll}
                          className="rounded border-slate-600 bg-slate-900 text-sky-500 cursor-pointer"
                        />
                      </th>
                    )}
                    <th className="py-2.5 pr-3">Reference</th>
                    <th className="py-2.5 px-3">Full Name</th>
                    <th className="py-2.5 px-3">Contact</th>
                    <th className="py-2.5 px-3 text-right">Tickets</th>
                    <th className="py-2.5 px-3">Eligibility</th>
                    <th className="py-2.5 pl-3 text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/70 text-xs">
                  {entrants.map((entry) => {
                    const checked = selectedIds.includes(entry.id);
                    return (
                      <tr
                        key={entry.id}
                        className={
                          checked
                            ? 'bg-sky-950/35 hover:bg-sky-950/45'
                            : 'hover:bg-slate-900/40'
                        }
                      >
                        {canBatchDelete && (
                          <td className="py-2.5 pr-3">
                            <input
                              type="checkbox"
                              aria-label={`Select entrant ${entry.externalRef}`}
                              checked={checked}
                              onChange={() => toggleRow(entry.id)}
                              className="rounded border-slate-600 bg-slate-900 text-sky-500 cursor-pointer"
                            />
                          </td>
                        )}
                        <td className="py-2.5 pr-3 font-mono-tabular text-sky-300">
                          {entry.externalRef}
                        </td>
                        <td className="py-2.5 px-3 font-medium text-white">{entry.fullName}</td>
                        <td className="py-2.5 px-3 text-slate-400">
                          {[entry.email, entry.phone].filter(Boolean).join(' · ') || '—'}
                        </td>
                        <td className="py-2.5 px-3 font-mono-tabular text-right text-amber-300 font-semibold">
                          {entry.ticketCount}
                        </td>
                        <td className="py-2.5 px-3">
                          {entry.eligible ? (
                            <span className="inline-flex items-center gap-1 text-emerald-300 font-semibold">
                              <CircleCheck className="w-3.5 h-3.5" />
                              Eligible
                            </span>
                          ) : (
                            <div>
                              <span className="inline-flex items-center gap-1 text-red-300 font-semibold">
                                <CircleX className="w-3.5 h-3.5" />
                                Ineligible
                              </span>
                              {entry.ineligibilityReason && (
                                <p className="text-[11px] text-slate-400 mt-0.5">
                                  {entry.ineligibilityReason}
                                </p>
                              )}
                            </div>
                          )}
                        </td>
                        <td className="py-2.5 pl-3 text-right">
                          {canEdit && !isLocked ? (
                            <button
                              type="button"
                              onClick={() => handleToggleEligibility(entry)}
                              className="px-2.5 py-1 rounded bg-slate-800 hover:bg-slate-700 text-[11px] font-semibold text-slate-200 cursor-pointer"
                            >
                              {entry.eligible ? 'Exclude' : 'Restore'}
                            </button>
                          ) : (
                            <span className="text-[11px] text-slate-500">Locked</span>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </>
        )}
      </div>

      {batches.length > 0 && (
        <div className="betlink-card rounded-2xl p-4 sm:p-5">
          <h3 className="font-display text-sm font-bold text-white mb-3">
            Import Batches ({batches.length})
          </h3>
          <div className="space-y-2 text-xs">
            {batches.map((batch) => (
              <div
                key={batch.id}
                className="betlink-card-subtle rounded-lg px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2"
              >
                <div className="min-w-0 break-words">
                  <span className="font-semibold text-white break-all">{batch.filename}</span>
                  <span className="text-slate-400 ml-2">
                    ({batch.fileType.toUpperCase()}) · Imported by {batch.importedByEmail || 'Admin'}
                  </span>
                </div>
                <div className="font-mono-tabular text-slate-300 shrink-0">
                  {batch.importedRows}/{batch.totalRows} imported ({batch.skippedRows} skipped) ·{' '}
                  {formatDateTime(batch.createdAt)}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

interface WinnersViewProps {
  draws: Draw[];
  userRole: UserRole;
  onRefreshDashboard: () => Promise<void> | void;
}

export function WinnersView({ draws, userRole, onRefreshDashboard }: WinnersViewProps) {
  const selectableDraws = draws.filter((d) => ['active', 'paused', 'upcoming'].includes(d.status));
  const [selectedDrawId, setSelectedDrawId] = useState<string>(() => selectableDraws[0]?.id || '');
  const [selectedPrizeId, setSelectedPrizeId] = useState<string>('');
  const [allowRepeatWinner, setAllowRepeatWinner] = useState(false);
  const [winners, setWinners] = useState<Winner[]>([]);
  const [loading, setLoading] = useState(true);
  const [selecting, setSelecting] = useState(false);
  const [rejectingId, setRejectingId] = useState<string | null>(null);
  const [rejectReason, setRejectReason] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  const canSelect = canEditRole(userRole);
  const isAdmin = isAdminRole(userRole);
  const selectedDraw = selectableDraws.find((d) => d.id === selectedDrawId) || null;

  useEffect(() => {
    if (!selectedDrawId && selectableDraws.length > 0) {
      setSelectedDrawId(selectableDraws[0].id);
    }
  }, [selectableDraws, selectedDrawId]);

  useEffect(() => {
    if (selectedDraw && selectedDraw.prizes.length > 0) {
      if (!selectedDraw.prizes.some((p) => p.id === selectedPrizeId)) {
        setSelectedPrizeId(selectedDraw.prizes[0].id || '');
      }
    } else {
      setSelectedPrizeId('');
    }
  }, [selectedDraw, selectedPrizeId]);

  const loadWinners = useCallback(async () => {
    setLoading(true);
    try {
      const res = await api.get<{ winners: Winner[] }>('/api/winners');
      setWinners(res.winners);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Failed to load winner records');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadWinners();
  }, [loadWinners]);

  async function handleRunFairDraw() {
    if (!selectedDrawId || !selectedPrizeId) return;
    setError(null);
    setSuccessMsg(null);
    setSelecting(true);
    try {
      const res = await api.post<{ selection: Winner }>(
        `/api/draws/${selectedDrawId}/select-winner`,
        {
          prizeId: selectedPrizeId,
          allowRepeatWinner,
        }
      );
      setSuccessMsg(
        `Provisional winner selected: ${res.selection.entrantName} (${res.selection.entrantRef}) for ${res.selection.prizeTitle}. Receipt: ${res.selection.auditReceiptHash.slice(0, 16)}… Awaiting Admin Finalization.`
      );
      await loadWinners();
      onRefreshDashboard();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Winner selection failed');
    } finally {
      setSelecting(false);
    }
  }

  async function handleFinalizeWinner(id: string) {
    setError(null);
    try {
      await api.post(`/api/winners/${id}/finalize`);
      await loadWinners();
      onRefreshDashboard();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Finalize Winner failed');
    }
  }

  async function handleRejectWinner(id: string) {
    if (!rejectReason.trim()) return;
    setError(null);
    try {
      await api.post(`/api/winners/${id}/reject`, { reason: rejectReason.trim() });
      setRejectingId(null);
      setRejectReason('');
      await loadWinners();
      onRefreshDashboard();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Rejection failed');
    }
  }

  async function handleExportCertificate(winner: Winner) {
    setError(null);
    try {
      await downloadFile(
        `/api/winners/${winner.id}/certificate`,
        `selection_certificate_${winner.campaignCode}_${winner.id.slice(0, 8)}.pdf`
      );
    } catch (err) {
      setError(
        err instanceof ApiError ? err.message : 'Failed to export Selection Certificate PDF'
      );
    }
  }

  const pendingWinners = winners.filter((w) => w.approvalStatus === 'pending_approval');
  const approvedWinners = winners.filter((w) => w.approvalStatus === 'approved');
  const rejectedWinners = winners.filter((w) => w.approvalStatus === 'rejected');

  return (
    <div className="space-y-6">
      {canSelect && (
        <section className="betlink-card rounded-2xl p-4 sm:p-5">
          <div className="flex items-start justify-between gap-4 mb-4">
            <div className="min-w-0">
              <h3 className="font-display text-base font-bold text-white flex items-center gap-2">
                <Sparkles className="w-4 h-4 text-amber-400 shrink-0" />
                <span>Auditable Winner Selection Console</span>
              </h3>
              <p className="text-xs text-slate-400 mt-0.5">
                Uses server-side CSPRNG (crypto.randomInt) weighted by ticket count, logs every
                selection event with timestamp & user ID in audit_logs, and requires an Admin to
                execute Finalize Winner.
              </p>
            </div>
          </div>

          {selectableDraws.length === 0 ? (
            <div className="rounded-xl bg-slate-950/60 border border-slate-800 p-5 text-xs text-slate-400">
              No active, upcoming, or paused draws available for winner selection. Publish a draw
              first.
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-12 gap-4 items-end">
              <div className="md:col-span-5 min-w-0">
                <label className="block text-xs font-medium text-slate-300 mb-1.5">
                  Target Draw Campaign
                </label>
                <select
                  value={selectedDrawId}
                  onChange={(e) => setSelectedDrawId(e.target.value)}
                  className="w-full min-h-[40px] rounded-lg bg-slate-950/80 border border-slate-700/80 px-3 py-2 text-xs text-white"
                >
                  {selectableDraws.map((draw) => (
                    <option key={draw.id} value={draw.id}>
                      {draw.campaignCode} — {draw.title} ({draw.eligibleEntrants} eligible /{' '}
                      {draw.eligibleTickets} tickets)
                    </option>
                  ))}
                </select>
              </div>

              <div className="md:col-span-4 min-w-0">
                <label className="block text-xs font-medium text-slate-300 mb-1.5">
                  Prize Tier
                </label>
                <select
                  value={selectedPrizeId}
                  onChange={(e) => setSelectedPrizeId(e.target.value)}
                  className="w-full min-h-[40px] rounded-lg bg-slate-950/80 border border-slate-700/80 px-3 py-2 text-xs text-white"
                >
                  {(selectedDraw?.prizes || []).map((prize) => (
                    <option key={prize.id} value={prize.id}>
                      #{prize.rankOrder} {prize.title} ({prize.valueDisplay} · Qty {prize.quantity})
                    </option>
                  ))}
                </select>
              </div>

              <div className="md:col-span-3">
                <button
                  type="button"
                  disabled={selecting || !selectedPrizeId || (selectedDraw?.eligibleEntrants ?? 0) === 0}
                  onClick={handleRunFairDraw}
                  className="w-full min-h-[40px] betlink-gold-btn py-2 px-4 rounded-lg text-xs font-bold flex items-center justify-center gap-1.5 disabled:opacity-50 cursor-pointer"
                >
                  <Trophy className="w-4 h-4" />
                  <span>{selecting ? 'Selecting...' : 'Run Fair Draw'}</span>
                </button>
              </div>

              <div className="md:col-span-12 flex items-center justify-between flex-wrap gap-2 text-xs text-slate-400">
                <label className="inline-flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={allowRepeatWinner}
                    onChange={(e) => setAllowRepeatWinner(e.target.checked)}
                    className="rounded border-slate-600 bg-slate-900"
                  />
                  <span>
                    Allow an entrant who already won a prize in this draw to win another tier
                  </span>
                </label>
                {selectedDraw && (
                  <span className="font-mono-tabular text-sky-300">
                    Pool: {selectedDraw.eligibleEntrants} eligible entrants ·{' '}
                    {selectedDraw.eligibleTickets} total ticket weight
                  </span>
                )}
              </div>
            </div>
          )}

          {successMsg && (
            <div className="mt-4 rounded-xl bg-emerald-950/60 border border-emerald-500/40 px-4 py-3 text-xs text-emerald-200 break-words">
              {successMsg}
            </div>
          )}
        </section>
      )}

      {error && (
        <div
          role="alert"
          className="rounded-xl bg-red-950/80 border border-red-500/40 px-4 py-3 text-sm text-red-200"
        >
          {error}
        </div>
      )}

      <section className="betlink-card rounded-2xl p-4 sm:p-5">
        <div className="flex items-center justify-between gap-4 flex-wrap mb-4">
          <div className="flex items-center gap-2">
            <ShieldAlert className="w-5 h-5 text-amber-400 shrink-0" />
            <h3 className="font-display text-base font-bold text-white">
              Pending Finalization ({pendingWinners.length})
            </h3>
          </div>
          {!isAdmin && pendingWinners.length > 0 && (
            <span className="text-xs text-amber-300">
              Only Admins can execute the Finalize Winner process.
            </span>
          )}
        </div>

        {loading ? (
          <p className="text-xs text-slate-400 py-6 text-center">Loading selections...</p>
        ) : pendingWinners.length === 0 ? (
          <p className="text-xs text-slate-400 py-6 text-center">
            No provisional winners waiting for finalization.
          </p>
        ) : (
          <div className="space-y-3">
            {pendingWinners.map((winner) => (
              <div key={winner.id} className="betlink-card-subtle rounded-xl p-4 space-y-3">
                <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="px-2 py-0.5 rounded bg-amber-950/90 border border-amber-500/45 text-amber-300 text-[11px] font-semibold">
                        Pending Finalization
                      </span>
                      <span className="font-mono-tabular text-xs text-sky-300">
                        {winner.campaignCode}
                      </span>
                      <span className="text-xs text-slate-400 break-words">· {winner.drawTitle}</span>
                    </div>
                    <p className="text-base font-bold text-white mt-1.5 break-words">
                      {winner.entrantName}{' '}
                      <span className="font-mono-tabular text-xs text-slate-400">
                        ({winner.entrantRef})
                      </span>
                    </p>
                    <p className="text-xs text-amber-300 font-semibold break-words">
                      Prize: {winner.prizeTitle} · {winner.prizeValue}
                    </p>
                  </div>

                  {isAdmin && (
                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={() => handleFinalizeWinner(winner.id)}
                        className="min-h-[40px] inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-xs font-bold text-white cursor-pointer"
                      >
                        <CircleCheck className="w-4 h-4" />
                        Finalize Winner
                      </button>
                      <button
                        type="button"
                        onClick={() => handleExportCertificate(winner)}
                        className="min-h-[40px] inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-600/60 text-xs font-semibold text-sky-300 cursor-pointer"
                      >
                        <FileDown className="w-4 h-4" />
                        Certificate PDF
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          setRejectingId(rejectingId === winner.id ? null : winner.id)
                        }
                        className="min-h-[40px] inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-red-900/70 hover:bg-red-800 border border-red-500/40 text-xs font-semibold text-red-100 cursor-pointer"
                      >
                        <CircleX className="w-4 h-4" />
                        Reject
                      </button>
                    </div>
                  )}
                </div>

                <div className="rounded-lg bg-slate-950/80 border border-slate-800 p-3 grid grid-cols-1 sm:grid-cols-3 gap-2 text-[11px] font-mono-tabular text-slate-300">
                  <div className="min-w-0">
                    <span className="text-slate-500 block">Eligible Pool / Weight</span>
                    {winner.eligiblePoolCount} entrants / {winner.totalTicketsWeight} tickets (idx
                    #{winner.randomIndex})
                  </div>
                  <div className="min-w-0 break-all sm:truncate">
                    <span className="text-slate-500 block">Pool SHA-256</span>
                    {winner.poolSha256}
                  </div>
                  <div className="min-w-0 break-all sm:truncate">
                    <span className="text-slate-500 block">Audit Receipt SHA-256</span>
                    {winner.auditReceiptHash}
                  </div>
                </div>

                {rejectingId === winner.id && (
                  <div className="flex flex-col sm:flex-row gap-2 pt-2">
                    <input
                      type="text"
                      value={rejectReason}
                      onChange={(e) => setRejectReason(e.target.value)}
                      placeholder="Enter mandatory audit reason for rejecting this provisional winner..."
                      className="flex-1 min-h-[40px] rounded-lg bg-slate-950 border border-red-500/40 px-3 py-2 text-xs text-white"
                    />
                    <button
                      type="button"
                      onClick={() => handleRejectWinner(winner.id)}
                      className="min-h-[40px] px-4 py-2 rounded-lg bg-red-600 hover:bg-red-500 text-xs font-bold text-white cursor-pointer"
                    >
                      Confirm Rejection
                    </button>
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </section>

      <section className="betlink-card rounded-2xl p-4 sm:p-5">
        <div className="flex items-center gap-2 mb-4">
          <ShieldCheck className="w-5 h-5 text-emerald-400 shrink-0" />
          <h3 className="font-display text-base font-bold text-white">
            Finalized Winners Ledger ({approvedWinners.length})
          </h3>
        </div>

        {approvedWinners.length === 0 ? (
          <p className="text-xs text-slate-400 py-6 text-center">
            No finalized winners recorded yet.
          </p>
        ) : (
          <>
            <div className="md:hidden space-y-2.5">
              {approvedWinners.map((winner) => (
                <div
                  key={winner.id}
                  className="betlink-card-subtle rounded-xl p-3.5 space-y-2 text-xs"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="font-semibold text-white break-words">{winner.entrantName}</p>
                      <p className="font-mono-tabular text-[11px] text-sky-300 break-words">
                        {winner.entrantRef}
                      </p>
                    </div>
                    <span className="font-mono-tabular font-bold text-amber-300 shrink-0">
                      {winner.prizeValue}
                    </span>
                  </div>

                  <p className="text-slate-200 break-words">
                    {winner.drawTitle}{' '}
                    <span className="font-mono-tabular text-slate-400">
                      ({winner.campaignCode})
                    </span>{' '}
                    · {winner.prizeTitle}
                  </p>

                  <div className="grid grid-cols-2 gap-2 pt-2 border-t border-slate-800/80 text-[11px] text-slate-400">
                    <div className="min-w-0">
                      <span className="block text-slate-500">Finalized By</span>
                      <span className="text-slate-300 break-words">
                        {winner.approvedByEmail || 'Admin'}
                      </span>
                    </div>
                    <div className="min-w-0 text-right">
                      <span className="block text-slate-500">Finalized At</span>
                      <span className="font-mono-tabular text-slate-300">
                        {formatDateTime(winner.approvedAt)}
                      </span>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2 pt-1.5">
                    <span className="font-mono-tabular text-[11px] text-emerald-300 break-all">
                      Receipt: {winner.auditReceiptHash.slice(0, 18)}…
                    </span>
                    {isAdmin && (
                      <button
                        type="button"
                        onClick={() => handleExportCertificate(winner)}
                        className="min-h-[38px] betlink-blue-btn inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer"
                      >
                        <FileDown className="w-3.5 h-3.5" />
                        Export PDF
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>

            <div className="hidden md:block overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-800 text-[11px] font-semibold text-slate-400">
                    <th className="py-2.5 pr-3">Winner</th>
                    <th className="py-2.5 px-3">Draw Campaign</th>
                    <th className="py-2.5 px-3">Prize</th>
                    <th className="py-2.5 px-3">Finalized By</th>
                    <th className="py-2.5 px-3">Finalized At</th>
                    <th className="py-2.5 px-3">Audit Receipt</th>
                    {isAdmin && <th className="py-2.5 pl-3 text-right">Certificate</th>}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/70 text-xs">
                  {approvedWinners.map((winner) => (
                    <tr key={winner.id} className="hover:bg-slate-900/40">
                      <td className="py-3 pr-3">
                        <div className="font-semibold text-white">{winner.entrantName}</div>
                        <div className="font-mono-tabular text-[11px] text-sky-300">
                          {winner.entrantRef}
                        </div>
                      </td>
                      <td className="py-3 px-3 text-slate-200">
                        <div>{winner.drawTitle}</div>
                        <div className="font-mono-tabular text-[11px] text-slate-400">
                          {winner.campaignCode}
                        </div>
                      </td>
                      <td className="py-3 px-3">
                        <div className="text-slate-200">{winner.prizeTitle}</div>
                        <div className="font-mono-tabular font-bold text-amber-300">
                          {winner.prizeValue}
                        </div>
                      </td>
                      <td className="py-3 px-3 text-slate-300">
                        {winner.approvedByEmail || 'Admin'}
                      </td>
                      <td className="py-3 px-3 font-mono-tabular text-slate-300 whitespace-nowrap">
                        {formatDateTime(winner.approvedAt)}
                      </td>
                      <td className="py-3 px-3 font-mono-tabular text-[11px] text-emerald-300">
                        {winner.auditReceiptHash.slice(0, 18)}…
                      </td>
                      {isAdmin && (
                        <td className="py-3 pl-3 text-right whitespace-nowrap">
                          <button
                            type="button"
                            onClick={() => handleExportCertificate(winner)}
                            className="betlink-blue-btn inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer"
                          >
                            <FileDown className="w-3.5 h-3.5" />
                            Export PDF
                          </button>
                        </td>
                      )}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )}

        {rejectedWinners.length > 0 && (
          <div className="mt-6 pt-4 border-t border-slate-800">
            <h4 className="text-xs font-semibold text-slate-400 mb-2">
              Rejected Selections ({rejectedWinners.length})
            </h4>
            <div className="space-y-1.5 text-xs text-slate-400">
              {rejectedWinners.map((winner) => (
                <div
                  key={winner.id}
                  className="flex flex-wrap justify-between gap-2 bg-slate-950/60 px-3 py-2 rounded"
                >
                  <span className="min-w-0 break-words">
                    {winner.entrantName} ({winner.entrantRef}) · {winner.drawTitle} ·{' '}
                    {winner.prizeTitle}
                  </span>
                  <span className="text-red-300 break-words">Reason: {winner.rejectionReason}</span>
                </div>
              ))}
            </div>
          </div>
        )}
      </section>
    </div>
  );
}

export function CustomersView() {
  const [customers, setCustomers] = useState<CustomerRecord[]>([]);
  const [query, setQuery] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const [showAddModal, setShowAddModal] = useState(false);

  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [idNumber, setIdNumber] = useState('');
  const [dateOfBirth, setDateOfBirth] = useState('');
  const [password, setPassword] = useState('');
  const [kycVerified, setKycVerified] = useState(false);
  const [creating, setCreating] = useState(false);
  const [importing, setImporting] = useState(false);

  const loadCustomers = useCallback(async (q: string) => {
    setLoading(true);
    try {
      const qs = q.trim() ? `?q=${encodeURIComponent(q.trim())}` : '';
      const res = await api.get<{ customers: CustomerRecord[] }>(`/api/customers${qs}`);
      setCustomers(res.customers);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Failed to load customers');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadCustomers('');
  }, [loadCustomers]);

  async function handleFilter(e: FormEvent) {
    e.preventDefault();
    await loadCustomers(query);
  }

  async function handleCreateCustomer(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setSuccess(null);
    setCreating(true);
    try {
      const res = await api.post<{ customer: CustomerRecord }>('/api/customers', {
        fullName: fullName.trim(),
        email: email.trim(),
        phone: phone.trim(),
        idNumber: idNumber.trim(),
        dateOfBirth: dateOfBirth || '',
        kycVerified,
        password: password.trim() || undefined,
      });
      setSuccess(
        `Customer ${res.customer.email} (${res.customer.customerCode}) created.`
      );
      setShowAddModal(false);
      setFullName('');
      setEmail('');
      setPhone('');
      setIdNumber('');
      setDateOfBirth('');
      setPassword('');
      setKycVerified(false);
      await loadCustomers(query);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Failed to create customer');
    } finally {
      setCreating(false);
    }
  }

  async function handleUpdateCustomer(
    customer: CustomerRecord,
    patch: { kycVerified?: boolean; status?: 'active' | 'suspended' }
  ) {
    setError(null);
    setSuccess(null);
    try {
      await api.patch(`/api/customers/${customer.id}`, patch);
      setSuccess(`Updated customer record for ${customer.email}.`);
      await loadCustomers(query);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Failed to update customer');
    }
  }

  async function handleExportCsv() {
    setError(null);
    try {
      await downloadFile('/api/customers/export', 'drawmaster_customers.csv');
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Export failed');
    }
  }

  async function handleImportCsv(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setError(null);
    setSuccess(null);
    setImporting(true);
    try {
      const fd = new FormData();
      fd.append('file', file);
      const res = await api.upload<{
        importedRows: number;
        skippedRows: number;
        totalRows: number;
        errors: string[];
      }>('/api/customers/import', fd);
      if (res.importedRows === 0 && res.errors.length > 0) {
        setError(`No customers imported (${res.skippedRows} skipped): ${res.errors[0]}`);
      } else {
        const note =
          res.skippedRows > 0 && res.errors.length > 0
            ? ` First skipped reason: ${res.errors[0]}`
            : '';
        setSuccess(
          `Imported ${res.importedRows} of ${res.totalRows} customer(s) (${res.skippedRows} skipped).${note}`
        );
      }
      await loadCustomers(query);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Customer CSV import failed');
    } finally {
      setImporting(false);
    }
  }

  const kycCount = customers.filter((c) => c.kycVerified).length;
  const activeCount = customers.filter((c) => c.status === 'active').length;

  return (
    <div className="space-y-5">
      {error && (
        <div
          role="alert"
          className="rounded-xl bg-red-950/80 border border-red-500/40 px-4 py-3 text-sm text-red-200"
        >
          {error}
        </div>
      )}

      {success && (
        <div className="rounded-xl bg-emerald-950/75 border border-emerald-500/40 px-4 py-3 text-sm text-emerald-200">
          {success}
        </div>
      )}

      <div className="grid grid-cols-1 min-[360px]:grid-cols-2 sm:grid-cols-3 gap-3 sm:gap-4">
        <div className="betlink-card rounded-2xl p-3.5 sm:p-4 min-w-0">
          <p className="text-xs text-slate-400">Total Registered Customers</p>
          <p className="font-display text-xl sm:text-2xl font-extrabold text-white font-mono-tabular mt-1">
            {customers.length}
          </p>
        </div>
        <div className="betlink-card rounded-2xl p-3.5 sm:p-4 min-w-0">
          <p className="text-xs text-slate-400">KYC Verified Accounts</p>
          <p className="font-display text-xl sm:text-2xl font-extrabold text-emerald-300 font-mono-tabular mt-1">
            {kycCount}
          </p>
        </div>
        <div className="min-[360px]:col-span-2 sm:col-span-1 betlink-card rounded-2xl p-3.5 sm:p-4 min-w-0">
          <p className="text-xs text-slate-400">Active Standing</p>
          <p className="font-display text-xl sm:text-2xl font-extrabold text-sky-300 font-mono-tabular mt-1">
            {activeCount} / {customers.length}
          </p>
        </div>
      </div>

      <div className="betlink-card rounded-2xl p-4 flex flex-col xl:flex-row xl:items-center justify-between gap-3">
        <form onSubmit={handleFilter} className="flex items-center gap-2 w-full xl:flex-1 xl:max-w-md min-w-0">
          <div className="relative flex-1 min-w-0">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search by name, email, ID number, or BLC code..."
              className="w-full min-h-[40px] rounded-lg bg-slate-950/80 border border-slate-700/80 pl-9 pr-3 py-2 text-xs text-white placeholder:text-slate-500 focus:outline-none focus:border-sky-400"
            />
          </div>
          <button
            type="submit"
            className="min-h-[40px] px-3.5 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs font-semibold text-white cursor-pointer shrink-0"
          >
            Filter
          </button>
        </form>

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={handleExportCsv}
            className="min-h-[40px] inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-600/60 text-xs font-semibold text-white cursor-pointer"
          >
            <Download className="w-3.5 h-3.5 text-sky-400" />
            <span>Export CSV</span>
          </button>

          <label className="min-h-[40px] inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-600/60 text-xs font-semibold text-white cursor-pointer">
            <Upload className="w-3.5 h-3.5 text-emerald-400" />
            <span>{importing ? 'Importing...' : 'Import CSV'}</span>
            <input
              type="file"
              accept=".csv,text/csv"
              onChange={handleImportCsv}
              disabled={importing}
              className="hidden"
            />
          </label>

          <button
            type="button"
            onClick={() => setShowAddModal(true)}
            className="min-h-[40px] betlink-gold-btn inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-bold cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Add Customer</span>
          </button>
        </div>
      </div>

      <div className="betlink-card rounded-2xl overflow-hidden">
        {loading ? (
          <div className="p-10 text-center text-sm text-slate-400">
            Loading customer directory...
          </div>
        ) : customers.length === 0 ? (
          <div className="p-10 text-center text-sm text-slate-400">
            No customer records found. Customers can self-register on the sign-in screen or be added
            by an Administrator.
          </div>
        ) : (
          <>
            <div className="md:hidden divide-y divide-slate-800/70">
              {customers.map((customer) => (
                <div key={customer.id} className="p-4 space-y-2.5 text-xs">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="text-sm font-semibold text-white">{customer.fullName}</p>
                      <p className="text-[11px] text-slate-400">
                        Joined {formatDate(customer.createdAt)} · Entries:{' '}
                        <span className="font-mono-tabular text-white font-semibold">
                          {customer.entryCount ?? 0}
                        </span>
                      </p>
                    </div>
                    {customer.status === 'active' ? (
                      <span className="px-2 py-0.5 rounded text-[11px] font-semibold bg-sky-950/80 text-sky-300 border border-sky-500/40 shrink-0">
                        Active
                      </span>
                    ) : (
                      <span className="px-2 py-0.5 rounded text-[11px] font-semibold bg-red-950/80 text-red-300 border border-red-500/40 shrink-0">
                        Suspended
                      </span>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
                    <span className="font-mono-tabular text-sky-300">
                      {customer.customerCode} ·{' '}
                      <span className="text-slate-400">
                        {customer.idNumber ? `ID: ${customer.idNumber}` : 'ID: —'}
                      </span>
                    </span>
                    {customer.kycVerified ? (
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[11px] font-semibold bg-emerald-950/80 text-emerald-300 border border-emerald-500/40">
                        <ShieldCheck className="w-3 h-3" />
                        Verified
                      </span>
                    ) : (
                      <span className="px-2 py-0.5 rounded text-[11px] font-semibold bg-slate-800 text-slate-300 border border-slate-700">
                        Unverified
                      </span>
                    )}
                  </div>

                  <p className="text-slate-300 break-all">
                    {customer.email}{' '}
                    {customer.phone && (
                      <span className="text-slate-400 font-mono-tabular">· {customer.phone}</span>
                    )}
                  </p>

                  <div className="flex flex-wrap items-center gap-2 pt-1">
                    <button
                      type="button"
                      onClick={() =>
                        handleUpdateCustomer(customer, {
                          kycVerified: !customer.kycVerified,
                        })
                      }
                      className="flex-1 min-h-[40px] inline-flex items-center justify-center gap-1 px-3 py-2 rounded bg-slate-800 hover:bg-slate-700 text-xs font-medium text-slate-200 cursor-pointer"
                    >
                      <CircleCheck className="w-3.5 h-3.5 text-emerald-400" />
                      <span>{customer.kycVerified ? 'Unverify' : 'Verify KYC'}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        handleUpdateCustomer(customer, {
                          status: customer.status === 'active' ? 'suspended' : 'active',
                        })
                      }
                      className={`flex-1 min-h-[40px] inline-flex items-center justify-center gap-1 px-3 py-2 rounded text-xs font-medium cursor-pointer ${
                        customer.status === 'active'
                          ? 'bg-red-950/60 hover:bg-red-900/70 text-red-200 border border-red-500/30'
                          : 'bg-emerald-950/60 hover:bg-emerald-900/70 text-emerald-200 border border-emerald-500/30'
                      }`}
                    >
                      <Ban className="w-3.5 h-3.5" />
                      <span>{customer.status === 'active' ? 'Suspend' : 'Reactivate'}</span>
                    </button>
                  </div>
                </div>
              ))}
            </div>

            <div className="hidden md:block overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="bg-slate-950/70 text-xs uppercase text-slate-400 border-b border-slate-800">
                  <tr>
                    <th className="px-4 py-3">Customer</th>
                    <th className="px-4 py-3">Code</th>
                    <th className="px-4 py-3">Contact</th>
                    <th className="px-4 py-3">KYC</th>
                    <th className="px-4 py-3">Entries</th>
                    <th className="px-4 py-3">Status</th>
                    <th className="px-4 py-3 text-right">Admin Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/70">
                  {customers.map((customer) => (
                    <tr key={customer.id} className="hover:bg-slate-900/40">
                      <td className="px-4 py-3">
                        <p className="font-semibold text-white">{customer.fullName}</p>
                        <p className="text-xs text-slate-400">
                          Joined {formatDate(customer.createdAt)}
                        </p>
                      </td>
                      <td className="px-4 py-3 font-mono-tabular text-xs">
                        <p className="text-sky-300">{customer.customerCode}</p>
                        <p className="text-slate-400">
                          {customer.idNumber ? `ID: ${customer.idNumber}` : 'ID: —'}
                        </p>
                      </td>
                      <td className="px-4 py-3 text-xs">
                        <p className="text-slate-200">{customer.email}</p>
                        <p className="text-slate-400 font-mono-tabular">{customer.phone || '—'}</p>
                      </td>
                      <td className="px-4 py-3">
                        {customer.kycVerified ? (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-xs font-semibold bg-emerald-950/80 text-emerald-300 border border-emerald-500/40">
                            <ShieldCheck className="w-3 h-3" />
                            Verified
                          </span>
                        ) : (
                          <span className="px-2 py-0.5 rounded text-xs font-semibold bg-slate-800 text-slate-300 border border-slate-700">
                            Unverified
                          </span>
                        )}
                      </td>
                      <td className="px-4 py-3 font-mono-tabular text-white font-semibold">
                        {customer.entryCount ?? 0}
                      </td>
                      <td className="px-4 py-3">
                        {customer.status === 'active' ? (
                          <span className="px-2 py-0.5 rounded text-xs font-semibold bg-sky-950/80 text-sky-300 border border-sky-500/40">
                            Active
                          </span>
                        ) : (
                          <span className="px-2 py-0.5 rounded text-xs font-semibold bg-red-950/80 text-red-300 border border-red-500/40">
                            Suspended
                          </span>
                        )}
                      </td>
                      <td className="px-4 py-3 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() =>
                              handleUpdateCustomer(customer, {
                                kycVerified: !customer.kycVerified,
                              })
                            }
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-slate-800 hover:bg-slate-700 text-xs font-medium text-slate-200 cursor-pointer"
                          >
                            <CircleCheck className="w-3 h-3 text-emerald-400" />
                            <span>{customer.kycVerified ? 'Unverify' : 'Verify KYC'}</span>
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              handleUpdateCustomer(customer, {
                                status: customer.status === 'active' ? 'suspended' : 'active',
                              })
                            }
                            className={`inline-flex items-center gap-1 px-2.5 py-1 rounded text-xs font-medium cursor-pointer ${
                              customer.status === 'active'
                                ? 'bg-red-950/60 hover:bg-red-900/70 text-red-200 border border-red-500/30'
                                : 'bg-emerald-950/60 hover:bg-emerald-900/70 text-emerald-200 border border-emerald-500/30'
                            }`}
                          >
                            <Ban className="w-3 h-3" />
                            <span>{customer.status === 'active' ? 'Suspend' : 'Reactivate'}</span>
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )}
      </div>

      {showAddModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-black/75 backdrop-blur-xs overflow-y-auto">
          <div className="w-full max-w-md max-h-[92dvh] overflow-y-auto betlink-card rounded-2xl p-4 sm:p-6 space-y-4 my-auto">
            <div className="flex items-center justify-between gap-3 border-b border-slate-800 pb-3">
              <div className="flex items-center gap-2 text-white min-w-0">
                <UserPlus className="w-5 h-5 text-amber-400 shrink-0" />
                <h3 className="font-display text-lg font-bold truncate">Add Customer Account</h3>
              </div>
              <button
                type="button"
                onClick={() => setShowAddModal(false)}
                aria-label="Close modal"
                className="shrink-0 min-h-[40px] min-w-[40px] inline-flex items-center justify-center rounded-lg text-slate-400 hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleCreateCustomer} className="space-y-3.5">
              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1">Full Name</label>
                <input
                  type="text"
                  required
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  className="w-full min-h-[40px] rounded-lg bg-slate-950/80 border border-slate-700 px-3 py-2 text-sm text-white"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1">Email</label>
                <input
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  className="w-full min-h-[40px] rounded-lg bg-slate-950/80 border border-slate-700 px-3 py-2 text-sm text-white"
                />
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="min-w-0">
                  <label className="block text-xs font-medium text-slate-300 mb-1">Phone</label>
                  <input
                    type="tel"
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    className="w-full min-h-[40px] rounded-lg bg-slate-950/80 border border-slate-700 px-3 py-2 text-sm text-white"
                  />
                </div>
                <div className="min-w-0">
                  <label className="block text-xs font-medium text-slate-300 mb-1">
                    Date of Birth (18+)
                  </label>
                  <input
                    type="date"
                    value={dateOfBirth}
                    onChange={(e) => setDateOfBirth(e.target.value)}
                    className="w-full min-h-[40px] rounded-lg bg-slate-950/80 border border-slate-700 px-3 py-2 text-sm text-white font-mono-tabular"
                  />
                </div>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1">ID Number</label>
                <input
                  type="text"
                  maxLength={40}
                  value={idNumber}
                  onChange={(e) => setIdNumber(e.target.value)}
                  placeholder="National ID or Passport number"
                  className="w-full min-h-[40px] rounded-lg bg-slate-950/80 border border-slate-700 px-3 py-2 text-sm text-white font-mono-tabular placeholder:text-slate-500"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1">
                  Portal Password (Optional, min 8 chars to enable login)
                </label>
                <input
                  type="password"
                  minLength={8}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Leave blank for CRM-only record"
                  className="w-full min-h-[40px] rounded-lg bg-slate-950/80 border border-slate-700 px-3 py-2 text-sm text-white"
                />
              </div>
              <label className="flex items-center gap-2 text-xs text-slate-200 cursor-pointer">
                <input
                  type="checkbox"
                  checked={kycVerified}
                  onChange={(e) => setKycVerified(e.target.checked)}
                  className="rounded border-slate-600 bg-slate-900 text-sky-500"
                />
                <span>Mark KYC Verified upon creation</span>
              </label>

              <div className="flex flex-wrap justify-end gap-2 pt-3 border-t border-slate-800">
                <button
                  type="button"
                  onClick={() => setShowAddModal(false)}
                  className="min-h-[40px] px-4 py-2 rounded-lg text-xs font-semibold text-slate-300 hover:bg-slate-800 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={creating}
                  className="min-h-[40px] betlink-gold-btn px-4 py-2 rounded-lg text-xs font-bold cursor-pointer disabled:opacity-60"
                >
                  {creating ? 'Creating...' : 'Create Customer'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}

interface ReportsViewProps {
  userRole: UserRole;
}

export function ReportsView({ userRole }: ReportsViewProps) {
  const [summary, setSummary] = useState<ReportsSummary | null>(null);
  const [loading, setLoading] = useState(true);
  const [exporting, setExporting] = useState<'csv' | 'pdf' | null>(null);
  const [error, setError] = useState<string | null>(null);
  const isAdmin = isAdminRole(userRole);

  const loadReports = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await api.get<ReportsSummary>('/api/reports/summary');
      setSummary(res);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Failed to load compliance reports');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadReports();
  }, [loadReports]);

  async function handleExport(format: 'csv' | 'pdf') {
    setError(null);
    setExporting(format);
    try {
      const filename =
        format === 'pdf' ? 'drawmaster_compliance_report.pdf' : 'drawmaster_campaigns_report.csv';
      await downloadFile(`/api/reports/export?format=${format}`, filename);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : `Failed to export ${format.toUpperCase()}`);
    } finally {
      setExporting(null);
    }
  }

  return (
    <div className="space-y-5">
      {error && (
        <div
          role="alert"
          className="rounded-xl bg-red-950/80 border border-red-500/40 px-4 py-3 text-sm text-red-200"
        >
          {error}
        </div>
      )}

      <div className="betlink-card rounded-2xl p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-start sm:items-center gap-2.5 min-w-0">
          <ChartColumn className="w-5 h-5 text-sky-400 shrink-0 mt-0.5 sm:mt-0" />
          <div className="min-w-0">
            <h2 className="font-display text-base font-bold text-white">
              Operational & Regulatory Compliance Reporting
            </h2>
            <p className="text-xs text-slate-400">
              Live aggregations queried directly from campaigns, customer KYC records, entrants, and
              approved winner selections.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={loadReports}
            disabled={loading}
            className="min-h-[40px] inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs font-semibold text-white cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            <span>Refresh</span>
          </button>
          {isAdmin && (
            <>
              <button
                type="button"
                disabled={exporting !== null}
                onClick={() => handleExport('csv')}
                className="min-h-[40px] inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-600/60 text-xs font-semibold text-white cursor-pointer disabled:opacity-60"
              >
                <FileSpreadsheet className="w-3.5 h-3.5 text-emerald-400" />
                <span>{exporting === 'csv' ? 'Exporting...' : 'Export CSV'}</span>
              </button>
              <button
                type="button"
                disabled={exporting !== null}
                onClick={() => handleExport('pdf')}
                className="min-h-[40px] betlink-gold-btn inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-bold cursor-pointer disabled:opacity-60"
              >
                <FileText className="w-3.5 h-3.5" />
                <span>{exporting === 'pdf' ? 'Building PDF...' : 'Export Compliance PDF'}</span>
                <Download className="w-3.5 h-3.5" />
              </button>
            </>
          )}
        </div>
      </div>

      {loading && !summary ? (
        <div className="betlink-card rounded-2xl p-10 text-center text-sm text-slate-400">
          Aggregating live database metrics...
        </div>
      ) : (
        summary && (
          <>
            <div className="grid grid-cols-1 min-[360px]:grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
              <div className="betlink-card rounded-2xl p-3.5 sm:p-4 min-w-0">
                <p className="text-xs text-slate-400">Total Campaigns</p>
                <p className="font-display text-xl sm:text-2xl font-extrabold text-white font-mono-tabular mt-1">
                  {summary.totals.totalDraws}
                </p>
                <p className="text-[11px] sm:text-xs text-slate-400 font-mono-tabular mt-1">
                  {summary.totals.activeDraws} active · {summary.totals.archivedDraws} archived
                </p>
              </div>
              <div className="betlink-card rounded-2xl p-3.5 sm:p-4 min-w-0">
                <p className="text-xs text-slate-400">Customers (KYC Verified)</p>
                <p className="font-display text-xl sm:text-2xl font-extrabold text-sky-300 font-mono-tabular mt-1">
                  {summary.totals.totalCustomers}
                </p>
                <p className="text-[11px] sm:text-xs text-emerald-300 font-mono-tabular mt-1">
                  {summary.totals.verifiedCustomers} KYC verified
                </p>
              </div>
              <div className="betlink-card rounded-2xl p-3.5 sm:p-4 min-w-0">
                <p className="text-xs text-slate-400">Eligible Entrants / Tickets</p>
                <p className="font-display text-xl sm:text-2xl font-extrabold text-white font-mono-tabular mt-1">
                  {summary.totals.eligibleEntrants}
                </p>
                <p className="text-[11px] sm:text-xs text-slate-400 font-mono-tabular mt-1">
                  {summary.totals.eligibleTickets} weighted tickets
                </p>
              </div>
              <div className="betlink-card rounded-2xl p-3.5 sm:p-4 min-w-0">
                <p className="text-xs text-slate-400">Finalized Winners</p>
                <p className="font-display text-xl sm:text-2xl font-extrabold text-amber-300 font-mono-tabular mt-1">
                  {summary.totals.finalizedWinners}
                </p>
                <p className="text-[11px] sm:text-xs text-slate-400 font-mono-tabular mt-1">
                  {summary.totals.pendingWinners} pending approval
                </p>
              </div>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
              <section className="betlink-card rounded-2xl overflow-hidden min-w-0">
                <div className="px-4 sm:px-5 py-3.5 border-b border-slate-800">
                  <h3 className="font-display text-sm font-bold text-white">
                    Breakdown by Campaign Type
                  </h3>
                </div>
                {summary.byDrawType.length === 0 ? (
                  <p className="p-6 text-xs text-slate-400 text-center">No campaign data yet.</p>
                ) : (
                  <>
                    <div className="md:hidden divide-y divide-slate-800/70">
                      {summary.byDrawType.map((row) => (
                        <div key={row.drawType} className="p-3.5 space-y-2 text-xs">
                          <p className="font-semibold text-white">{row.drawType}</p>
                          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 font-mono-tabular text-[11px]">
                            <div>
                              <span className="text-slate-400 block font-sans">Draws</span>
                              <span className="text-slate-200 font-semibold">{row.drawCount}</span>
                            </div>
                            <div className="text-right sm:text-left">
                              <span className="text-slate-400 block font-sans">Entrants</span>
                              <span className="text-slate-200 font-semibold">{row.totalEntrants}</span>
                            </div>
                            <div>
                              <span className="text-slate-400 block font-sans">Tickets</span>
                              <span className="text-sky-300 font-semibold">{row.eligibleTickets}</span>
                            </div>
                            <div className="text-right">
                              <span className="text-slate-400 block font-sans">Winners</span>
                              <span className="text-amber-300 font-semibold">{row.finalizedWinners}</span>
                            </div>
                          </div>
                        </div>
                      ))}
                    </div>

                    <div className="hidden md:block overflow-x-auto">
                      <table className="w-full text-left text-xs">
                        <thead className="bg-slate-950/60 text-slate-400 uppercase border-b border-slate-800">
                          <tr>
                            <th className="px-4 py-2.5">Type</th>
                            <th className="px-4 py-2.5 text-right">Draws</th>
                            <th className="px-4 py-2.5 text-right">Entrants</th>
                            <th className="px-4 py-2.5 text-right">Tickets</th>
                            <th className="px-4 py-2.5 text-right">Winners</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-800/70 font-mono-tabular">
                          {summary.byDrawType.map((row) => (
                            <tr key={row.drawType}>
                              <td className="px-4 py-2.5 font-sans font-semibold text-white">
                                {row.drawType}
                              </td>
                              <td className="px-4 py-2.5 text-right text-slate-200">
                                {row.drawCount}
                              </td>
                              <td className="px-4 py-2.5 text-right text-slate-200">
                                {row.totalEntrants}
                              </td>
                              <td className="px-4 py-2.5 text-right text-sky-300">
                                {row.eligibleTickets}
                              </td>
                              <td className="px-4 py-2.5 text-right text-amber-300">
                                {row.finalizedWinners}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </>
                )}
              </section>

              <section className="betlink-card rounded-2xl overflow-hidden min-w-0">
                <div className="px-4 sm:px-5 py-3.5 border-b border-slate-800">
                  <h3 className="font-display text-sm font-bold text-white">
                    Four-Month Cycle Performance
                  </h3>
                </div>
                {summary.byCycle.length === 0 ? (
                  <p className="p-6 text-xs text-slate-400 text-center">No cycle data yet.</p>
                ) : (
                  <>
                    <div className="md:hidden divide-y divide-slate-800/70">
                      {summary.byCycle.map((row) => (
                        <div key={row.cycleLabel} className="p-3.5 space-y-2 text-xs">
                          <p className="font-semibold text-white">{row.cycleLabel}</p>
                          <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 font-mono-tabular text-[11px]">
                            <div>
                              <span className="text-slate-400 block font-sans">Draws</span>
                              <span className="text-slate-200 font-semibold">{row.drawCount}</span>
                            </div>
                            <div className="text-right sm:text-left">
                              <span className="text-slate-400 block font-sans">Entrants</span>
                              <span className="text-slate-200 font-semibold">{row.totalEntrants}</span>
                            </div>
                            <div className="col-span-2 sm:col-span-1 sm:text-right">
                              <span className="text-slate-400 block font-sans">Eligible Tickets</span>
                              <span className="text-sky-300 font-semibold">{row.eligibleTickets}</span>
                            </div>
                          </div>
                        </div>
                      ))}
                    </div>

                    <div className="hidden md:block overflow-x-auto">
                      <table className="w-full text-left text-xs">
                        <thead className="bg-slate-950/60 text-slate-400 uppercase border-b border-slate-800">
                          <tr>
                            <th className="px-4 py-2.5">Cycle Window</th>
                            <th className="px-4 py-2.5 text-right">Draws</th>
                            <th className="px-4 py-2.5 text-right">Entrants</th>
                            <th className="px-4 py-2.5 text-right">Eligible Tickets</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-800/70 font-mono-tabular">
                          {summary.byCycle.map((row) => (
                            <tr key={row.cycleLabel}>
                              <td className="px-4 py-2.5 font-sans font-semibold text-white">
                                {row.cycleLabel}
                              </td>
                              <td className="px-4 py-2.5 text-right text-slate-200">
                                {row.drawCount}
                              </td>
                              <td className="px-4 py-2.5 text-right text-slate-200">
                                {row.totalEntrants}
                              </td>
                              <td className="px-4 py-2.5 text-right text-sky-300">
                                {row.eligibleTickets}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </>
                )}
              </section>
            </div>

            <section className="betlink-card rounded-2xl overflow-hidden">
              <div className="px-4 sm:px-5 py-3.5 border-b border-slate-800">
                <h3 className="font-display text-sm font-bold text-white">
                  Finalized Winners Audit Ledger
                </h3>
              </div>
              {summary.recentWinners.length === 0 ? (
                <p className="p-6 text-xs text-slate-400 text-center">
                  No finalized winner selections recorded yet.
                </p>
              ) : (
                <>
                  <div className="md:hidden divide-y divide-slate-800/70">
                    {summary.recentWinners.map((w) => (
                      <div key={w.auditReceiptHash} className="p-3.5 space-y-1.5 text-xs">
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <p className="font-semibold text-white break-words">{w.drawTitle}</p>
                            <p className="font-mono-tabular text-[11px] text-slate-400">
                              {w.campaignCode}
                            </p>
                          </div>
                          <span className="font-semibold text-amber-300 text-right shrink-0">
                            {w.prizeValue}
                          </span>
                        </div>
                        <p className="text-slate-200 break-words">
                          {w.winnerName}{' '}
                          <span className="font-mono-tabular text-slate-400">({w.entrantRef})</span>{' '}
                          · {w.prizeTitle}
                        </p>
                        <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono-tabular">
                          <span className="text-slate-300">{formatDateTime(w.approvedAt)}</span>
                          <span className="text-sky-300 break-all">{w.auditReceiptHash.slice(0, 16)}…</span>
                        </div>
                      </div>
                    ))}
                  </div>

                  <div className="hidden md:block overflow-x-auto">
                    <table className="w-full text-left text-xs">
                      <thead className="bg-slate-950/60 text-slate-400 uppercase border-b border-slate-800">
                        <tr>
                          <th className="px-4 py-2.5">Campaign</th>
                          <th className="px-4 py-2.5">Prize</th>
                          <th className="px-4 py-2.5">Winner</th>
                          <th className="px-4 py-2.5">Approved At</th>
                          <th className="px-4 py-2.5">Receipt Hash</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-800/70">
                        {summary.recentWinners.map((w) => (
                          <tr key={w.auditReceiptHash}>
                            <td className="px-4 py-2.5">
                              <span className="font-semibold text-white">{w.drawTitle}</span>{' '}
                              <span className="text-slate-400 font-mono-tabular">
                                ({w.campaignCode})
                              </span>
                            </td>
                            <td className="px-4 py-2.5 text-amber-300 font-semibold">
                              {w.prizeTitle} · {w.prizeValue}
                            </td>
                            <td className="px-4 py-2.5 text-slate-200">
                              {w.winnerName}{' '}
                              <span className="font-mono-tabular text-slate-400">
                                ({w.entrantRef})
                              </span>
                            </td>
                            <td className="px-4 py-2.5 font-mono-tabular text-slate-300">
                              {formatDateTime(w.approvedAt)}
                            </td>
                            <td className="px-4 py-2.5 font-mono-tabular text-sky-300">
                              {w.auditReceiptHash.slice(0, 16)}…
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </>
              )}
            </section>
          </>
        )
      )}
    </div>
  );
}

interface HistoryViewProps {
  userRole: UserRole;
  onTransition: (id: string, action: 'archive') => Promise<void>;
}

export function HistoryView({ userRole, onTransition }: HistoryViewProps) {
  const [history, setHistory] = useState<DrawHistoryItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const isAdmin = isAdminRole(userRole);

  const loadHistory = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await api.get<{ history: DrawHistoryItem[] }>('/api/history');
      setHistory(res.history);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Failed to load draw history');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadHistory();
  }, [loadHistory]);

  return (
    <div className="space-y-5">
      <div className="betlink-card rounded-2xl p-4 sm:p-5 flex items-center justify-between gap-4">
        <div className="flex items-start sm:items-center gap-3 min-w-0">
          <History className="w-5 h-5 text-sky-400 shrink-0 mt-0.5 sm:mt-0" />
          <div className="min-w-0">
            <h3 className="font-display text-base font-bold text-white">
              Permanent Draw History & Archive
            </h3>
            <p className="text-xs text-slate-400">
              Every completed and archived draw, along with approved winners and audit receipts, is
              preserved permanently and never overwritten by subsequent four-month cycles.
            </p>
          </div>
        </div>
      </div>

      {error && (
        <div
          role="alert"
          className="rounded-xl bg-red-950/80 border border-red-500/40 p-3 text-sm text-red-200"
        >
          {error}
        </div>
      )}

      {loading ? (
        <div className="betlink-card rounded-2xl p-10 text-center text-xs text-slate-400">
          Loading permanent draw history...
        </div>
      ) : history.length === 0 ? (
        <div className="betlink-card rounded-2xl p-10 text-center text-xs text-slate-400">
          No completed or archived draws yet. Once a draw has an approved winner and is marked
          Completed, it will appear here permanently.
        </div>
      ) : (
        <div className="space-y-4">
          {history.map((item) => {
            const badge = STATUS_BADGES[item.status];
            return (
              <div key={item.id} className="betlink-card rounded-2xl p-4 sm:p-5 space-y-4">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-slate-800">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="font-mono-tabular text-xs font-semibold text-sky-300">
                        {item.campaignCode}
                      </span>
                      <span
                        className={`px-2 py-0.5 rounded text-[11px] font-semibold ${badge.className}`}
                      >
                        {badge.label}
                      </span>
                      <span className="text-xs text-slate-400">
                        · Cycle {item.cycleIndex} ({item.cycleLabel})
                      </span>
                    </div>
                    <h4 className="font-display text-lg font-bold text-white mt-1 break-words">
                      {item.title}
                    </h4>
                  </div>

                  <div className="flex flex-wrap items-center justify-between sm:justify-end gap-3">
                    <div className="text-left sm:text-right text-xs">
                      <p className="font-mono-tabular text-amber-300 font-semibold">
                        Draw Date: {formatDate(item.drawDate)}
                      </p>
                      <p className="text-slate-400">
                        {item.eligibleEntrants} eligible entrants · {item.eligibleTickets} tickets
                      </p>
                    </div>
                    {isAdmin && item.status === 'completed' && (
                      <button
                        type="button"
                        onClick={async () => {
                          await onTransition(item.id, 'archive');
                          await loadHistory();
                        }}
                        className="min-h-[40px] inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-purple-600 hover:bg-purple-500 text-xs font-bold text-white cursor-pointer"
                      >
                        <Archive className="w-4 h-4" />
                        Archive
                      </button>
                    )}
                  </div>
                </div>

                {item.approvedWinners.length === 0 ? (
                  <p className="text-xs text-slate-400">
                    No finalized winner entries attached to this archived draw.
                  </p>
                ) : (
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                    {item.approvedWinners.map((winner) => (
                      <div key={winner.id} className="betlink-card-subtle rounded-xl p-3.5 min-w-0">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-sm font-bold text-white break-words">{winner.winnerName}</span>
                          <span className="font-mono-tabular text-sm font-extrabold text-amber-300 shrink-0">
                            {winner.prizeValue}
                          </span>
                        </div>
                        <p className="text-xs text-slate-300 mt-0.5 break-words">
                          {winner.prizeTitle} · Ref:{' '}
                          <span className="font-mono-tabular">{winner.entrantRef}</span>
                        </p>
                        <div className="mt-2 pt-2 border-t border-slate-800/80 flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-400 font-mono-tabular">
                          <span className="inline-flex items-center gap-1 text-emerald-300">
                            <ShieldCheck className="w-3.5 h-3.5 shrink-0" />
                            Finalized {formatDateTime(winner.approvedAt)}
                          </span>
                          <div className="flex items-center gap-2">
                            <span
                              className="truncate max-w-[120px]"
                              title={winner.auditReceiptHash}
                            >
                              {winner.auditReceiptHash.slice(0, 12)}…
                            </span>
                            {isAdmin && (
                              <button
                                type="button"
                                onClick={() =>
                                  downloadFile(
                                    `/api/winners/${winner.id}/certificate`,
                                    `selection_certificate_${item.campaignCode}_${winner.id.slice(0, 8)}.pdf`
                                  )
                                }
                                className="min-h-[34px] inline-flex items-center gap-1 px-2.5 py-1 rounded bg-sky-700/80 hover:bg-sky-600 text-white font-sans font-semibold cursor-pointer"
                              >
                                <FileDown className="w-3 h-3" />
                                PDF
                              </button>
                            )}
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

export function AuditLogsView() {
  const [logs, setLogs] = useState<AuditLog[]>([]);
  const [loading, setLoading] = useState(true);
  const [actionFilter, setActionFilter] = useState('all');
  const [error, setError] = useState<string | null>(null);

  const loadLogs = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await api.get<{ logs: AuditLog[] }>(
        `/api/audit-logs?action=${encodeURIComponent(actionFilter)}&limit=150`
      );
      setLogs(res.logs);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Failed to load audit logs');
    } finally {
      setLoading(false);
    }
  }, [actionFilter]);

  useEffect(() => {
    loadLogs();
  }, [loadLogs]);

  const actions = Array.from(new Set(logs.map((l) => l.action)));

  return (
    <div className="space-y-5">
      <div className="betlink-card rounded-2xl p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex items-start sm:items-center gap-3 min-w-0">
          <FileText className="w-5 h-5 text-sky-400 shrink-0 mt-0.5 sm:mt-0" />
          <div className="min-w-0">
            <h3 className="font-display text-base font-bold text-white">Immutable Audit Trail</h3>
            <p className="text-xs text-slate-400">
              Every authentication event, draw transition, entrant import, winner selection,
              approval, and database backup is logged.
            </p>
          </div>
        </div>
        <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5 w-full sm:w-auto">
          <select
            value={actionFilter}
            onChange={(e) => setActionFilter(e.target.value)}
            className="w-full sm:w-auto max-w-full min-h-[40px] rounded-lg bg-slate-950/80 border border-slate-700/80 px-3 py-2 text-xs text-white"
          >
            <option value="all">All Actions</option>
            {actions.map((act) => (
              <option key={act} value={act}>
                {act}
              </option>
            ))}
          </select>
          <button
            type="button"
            onClick={() => downloadFile('/api/audit-logs/export', 'drawmaster_audit_logs.csv')}
            className="min-h-[40px] betlink-blue-btn inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-semibold cursor-pointer shrink-0"
          >
            <Download className="w-4 h-4" />
            Export CSV
          </button>
        </div>
      </div>

      {error && (
        <div
          role="alert"
          className="rounded-xl bg-red-950/80 border border-red-500/40 p-3 text-sm text-red-200"
        >
          {error}
        </div>
      )}

      <div className="betlink-card rounded-2xl p-4 sm:p-5">
        {loading ? (
          <p className="py-10 text-center text-xs text-slate-400">Loading audit trail...</p>
        ) : logs.length === 0 ? (
          <p className="py-10 text-center text-xs text-slate-400">
            No audit entries match this filter.
          </p>
        ) : (
          <>
            <div className="md:hidden divide-y divide-slate-800/70">
              {logs.map((log) => (
                <div key={log.id} className="py-3 first:pt-0 last:pb-0 space-y-1 text-xs">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-mono-tabular text-sky-300 font-semibold break-all">
                      {log.action}
                    </span>
                    <span className="font-mono-tabular text-[11px] text-slate-400">
                      {formatDateTime(log.createdAt)}
                    </span>
                  </div>
                  <p className="text-slate-200 break-words">{log.summary}</p>
                  <p className="text-[11px] text-slate-400 break-all">
                    {log.actorEmail} · {log.actorRole}
                  </p>
                </div>
              ))}
            </div>

            <div className="hidden md:block overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-800 text-[11px] font-semibold text-slate-400">
                    <th className="py-2.5 pr-3">Timestamp</th>
                    <th className="py-2.5 px-3">Actor</th>
                    <th className="py-2.5 px-3">Action</th>
                    <th className="py-2.5 pl-3">Summary</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/70 text-xs">
                  {logs.map((log) => (
                    <tr key={log.id} className="hover:bg-slate-900/40">
                      <td className="py-2.5 pr-3 font-mono-tabular text-slate-400 whitespace-nowrap">
                        {formatDateTime(log.createdAt)}
                      </td>
                      <td className="py-2.5 px-3 whitespace-nowrap">
                        <div className="text-white">{log.actorEmail}</div>
                        <div className="text-[11px] text-slate-400">{log.actorRole}</div>
                      </td>
                      <td className="py-2.5 px-3 font-mono-tabular text-sky-300 whitespace-nowrap">
                        {log.action}
                      </td>
                      <td className="py-2.5 pl-3 text-slate-200">{log.summary}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )}
      </div>
    </div>
  );
}

interface SettingsViewProps {
  currentUser: AuthUser;
  onRefreshDashboard: () => Promise<void> | void;
}

export function SettingsView({ currentUser, onRefreshDashboard }: SettingsViewProps) {
  const isSAdmin = currentUser.role === 'sadmin';
  const isAdmin = isAdminRole(currentUser.role);
  const [users, setUsers] = useState<AuthUser[]>([]);
  const [backups, setBackups] = useState<BackupRecord[]>([]);
  const [requireDualApproval, setRequireDualApproval] = useState(false);
  const [cycleReminderDays, setCycleReminderDays] = useState(14);

  const [newName, setNewName] = useState('');
  const [newEmail, setNewEmail] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [newRole, setNewRole] = useState<'sadmin' | 'admin' | 'editor' | 'viewer'>('editor');
  const [creatingUser, setCreatingUser] = useState(false);
  const [creatingBackup, setCreatingBackup] = useState(false);
  const [restoring, setRestoring] = useState(false);
  const [savingSettings, setSavingSettings] = useState(false);
  const [issuedResetInfo, setIssuedResetInfo] = useState<{
    email: string;
    token: string;
    expiresAt: string;
  } | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const loadAll = useCallback(async () => {
    try {
      const settingsRes = await api.get<{
        settings: { requireDualApproval: boolean; cycleReminderDays: number };
      }>('/api/settings');
      setRequireDualApproval(settingsRes.settings.requireDualApproval);
      setCycleReminderDays(settingsRes.settings.cycleReminderDays);
      if (isAdmin) {
        const [usersRes, backupsRes] = await Promise.all([
          api.get<{ users: AuthUser[] }>('/api/users'),
          api.get<{ backups: BackupRecord[] }>('/api/backups'),
        ]);
        setUsers(usersRes.users);
        setBackups(backupsRes.backups);
      }
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Failed to load settings');
    }
  }, [isAdmin]);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  async function handleSaveSettings(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setSuccessMsg(null);
    setSavingSettings(true);
    try {
      await api.patch('/api/settings', {
        requireDualApproval,
        cycleReminderDays,
      });
      setSuccessMsg('Governance and scheduling settings saved.');
      onRefreshDashboard();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Failed to save settings');
    } finally {
      setSavingSettings(false);
    }
  }

  async function handleCreateUser(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setSuccessMsg(null);
    setCreatingUser(true);
    try {
      await api.post('/api/users', {
        fullName: newName.trim(),
        email: newEmail.trim(),
        password: newPassword,
        role: newRole,
      });
      setNewName('');
      setNewEmail('');
      setNewPassword('');
      setSuccessMsg('Team user account created.');
      await loadAll();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Failed to create user');
    } finally {
      setCreatingUser(false);
    }
  }

  async function handleToggleActive(user: AuthUser) {
    setError(null);
    try {
      await api.patch(`/api/users/${user.id}`, { isActive: !user.isActive });
      await loadAll();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Failed to update user');
    }
  }

  async function handleChangeRole(
    user: AuthUser,
    role: 'sadmin' | 'admin' | 'editor' | 'viewer'
  ) {
    setError(null);
    try {
      await api.patch(`/api/users/${user.id}`, { role });
      await loadAll();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Failed to change role');
    }
  }

  async function handleIssueResetToken(user: AuthUser) {
    setError(null);
    setSuccessMsg(null);
    try {
      const res = await api.post<{ email: string; token: string; expiresAt: string }>(
        `/api/users/${user.id}/reset-token`
      );
      setIssuedResetInfo(res);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Failed to issue reset token');
    }
  }

  async function handleCreateBackup() {
    setError(null);
    setSuccessMsg(null);
    setCreatingBackup(true);
    try {
      const res = await api.post<{ backup: BackupRecord }>('/api/backups');
      setSuccessMsg(`Database backup created: ${res.backup.filename}`);
      await loadAll();
      onRefreshDashboard();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Backup failed');
    } finally {
      setCreatingBackup(false);
    }
  }

  async function handleRestoreBackup(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setError(null);
    setSuccessMsg(null);
    setRestoring(true);
    try {
      const fd = new FormData();
      fd.append('backup', file);
      const res = await api.upload<{ safetyBackup: BackupRecord }>('/api/backups/restore', fd);
      setSuccessMsg(
        `Database restored successfully. Automatic pre-restore safety snapshot saved as ${res.safetyBackup.filename}.`
      );
      await loadAll();
      onRefreshDashboard();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Database restore failed');
    } finally {
      setRestoring(false);
    }
  }

  return (
    <div className="space-y-6">
      {error && (
        <div
          role="alert"
          className="rounded-xl bg-red-950/80 border border-red-500/40 p-3 text-sm text-red-200"
        >
          {error}
        </div>
      )}

      {successMsg && (
        <div className="rounded-xl bg-emerald-950/70 border border-emerald-500/40 p-3 text-sm text-emerald-200">
          {successMsg}
        </div>
      )}

      <section className="betlink-card rounded-2xl p-4 sm:p-5">
        <div className="flex items-center gap-2 mb-4">
          <ShieldCheck className="w-5 h-5 text-sky-400 shrink-0" />
          <h3 className="font-display text-base font-bold text-white">
            Approval Governance & Cycle Reminders
          </h3>
        </div>
        <form onSubmit={handleSaveSettings} className="space-y-4">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <label className="betlink-card-subtle rounded-xl p-4 flex items-start gap-3 cursor-pointer">
              <input
                type="checkbox"
                disabled={!isAdmin}
                checked={requireDualApproval}
                onChange={(e) => setRequireDualApproval(e.target.checked)}
                className="mt-0.5 rounded border-slate-600 bg-slate-900"
              />
              <div>
                <p className="text-sm font-semibold text-white">
                  Require Dual-Control Winner Approval
                </p>
                <p className="text-xs text-slate-400 mt-0.5">
                  When enabled, the administrator who runs winner selection cannot approve their
                  own selection — a second Super Admin or Auditor must approve.
                </p>
              </div>
            </label>

            <div className="betlink-card-subtle rounded-xl p-4">
              <label className="block text-sm font-semibold text-white mb-1">
                Cycle Reminder Lead Window (Days)
              </label>
              <input
                type="number"
                min={1}
                max={90}
                disabled={!isAdmin}
                value={cycleReminderDays}
                onChange={(e) => setCycleReminderDays(Math.max(1, Number(e.target.value) || 14))}
                className="w-full sm:w-32 min-h-[40px] rounded-lg bg-slate-950 border border-slate-700 px-3 py-1.5 text-sm text-white font-mono-tabular"
              />
              <p className="text-xs text-slate-400 mt-1">
                Notify administrators this many days before a four-month cycle draw date.
              </p>
            </div>
          </div>

          {isAdmin && (
            <button
              type="submit"
              disabled={savingSettings}
              className="min-h-[40px] betlink-blue-btn px-4 py-2 rounded-lg text-xs font-bold cursor-pointer"
            >
              {savingSettings ? 'Saving...' : 'Save Preferences'}
            </button>
          )}
        </form>
      </section>

      {isAdmin && (
        <section className="betlink-card rounded-2xl p-4 sm:p-5 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-start sm:items-center gap-2 min-w-0">
              <DatabaseBackup className="w-5 h-5 text-amber-400 shrink-0 mt-0.5 sm:mt-0" />
              <div className="min-w-0">
                <h3 className="font-display text-base font-bold text-white">
                  Database Backup & Restore
                </h3>
                <p className="text-xs text-slate-400">
                  Create hot transactional JSON snapshots with SHA-256 checksums or restore from a
                  verified `.json` backup.
                </p>
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-2.5">
              <button
                type="button"
                disabled={creatingBackup}
                onClick={handleCreateBackup}
                className="min-h-[40px] betlink-gold-btn px-4 py-2 rounded-lg text-xs font-bold cursor-pointer disabled:opacity-60"
              >
                {creatingBackup ? 'Creating Backup...' : 'Create Backup Now'}
              </button>
              <label className="min-h-[40px] inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-slate-900 hover:bg-slate-800 border border-slate-700 text-xs font-semibold text-white cursor-pointer">
                <Upload className="w-4 h-4 text-sky-400" />
                <span>{restoring ? 'Restoring...' : 'Restore from backup'}</span>
                <input
                  type="file"
                  accept=".json,application/json"
                  onChange={handleRestoreBackup}
                  disabled={restoring}
                  className="hidden"
                />
              </label>
            </div>
          </div>

          {backups.length === 0 ? (
            <p className="text-xs text-slate-400 py-4">No database backups created yet.</p>
          ) : (
            <>
              <div className="md:hidden space-y-2.5">
                {backups.map((bak) => (
                  <div
                    key={bak.id}
                    className="betlink-card-subtle rounded-xl p-3.5 space-y-2 text-xs"
                  >
                    <p className="font-mono-tabular text-white font-semibold break-all">
                      {bak.filename}
                    </p>
                    <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-300">
                      <span>
                        {bak.backupType} · <span className="font-mono-tabular">{formatBytes(bak.sizeBytes)}</span>
                      </span>
                      <span className="font-mono-tabular text-slate-400">
                        {formatDateTime(bak.createdAt)}
                      </span>
                    </div>
                    <div className="flex flex-wrap items-center justify-between gap-2 pt-1.5 border-t border-slate-800/80">
                      <span className="font-mono-tabular text-[11px] text-slate-400">
                        SHA-256: {bak.sha256.slice(0, 14)}…
                      </span>
                      <button
                        type="button"
                        onClick={() =>
                          downloadFile(`/api/backups/${bak.id}/download`, bak.filename)
                        }
                        className="min-h-[38px] inline-flex items-center gap-1 px-3 py-1.5 rounded bg-slate-800 hover:bg-slate-700 text-sky-300 font-semibold cursor-pointer"
                      >
                        <Download className="w-3.5 h-3.5" />
                        Download
                      </button>
                    </div>
                  </div>
                ))}
              </div>

              <div className="hidden md:block overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="border-b border-slate-800 text-[11px] font-semibold text-slate-400">
                      <th className="py-2 pr-3">Snapshot Filename</th>
                      <th className="py-2 px-3">Type</th>
                      <th className="py-2 px-3 text-right">Size</th>
                      <th className="py-2 px-3">SHA-256</th>
                      <th className="py-2 px-3">Created</th>
                      <th className="py-2 pl-3 text-right">Download</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-800/70 text-xs">
                    {backups.map((bak) => (
                      <tr key={bak.id}>
                        <td className="py-2.5 pr-3 font-mono-tabular text-white">{bak.filename}</td>
                        <td className="py-2.5 px-3 text-slate-300">{bak.backupType}</td>
                        <td className="py-2.5 px-3 font-mono-tabular text-right text-slate-300">
                          {formatBytes(bak.sizeBytes)}
                        </td>
                        <td className="py-2.5 px-3 font-mono-tabular text-slate-400">
                          {bak.sha256.slice(0, 16)}…
                        </td>
                        <td className="py-2.5 px-3 font-mono-tabular text-slate-300 whitespace-nowrap">
                          {formatDateTime(bak.createdAt)}
                        </td>
                        <td className="py-2.5 pl-3 text-right">
                          <button
                            type="button"
                            onClick={() =>
                              downloadFile(`/api/backups/${bak.id}/download`, bak.filename)
                            }
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-slate-800 hover:bg-slate-700 text-sky-300 font-semibold cursor-pointer"
                          >
                            <Download className="w-3.5 h-3.5" />
                            Download
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          )}
        </section>
      )}

      {isAdmin && (
        <section className="betlink-card rounded-2xl p-4 sm:p-5 space-y-5">
          <div className="flex items-start sm:items-center gap-2 min-w-0">
            <Users className="w-5 h-5 text-sky-400 shrink-0 mt-0.5 sm:mt-0" />
            <div className="min-w-0">
              <h3 className="font-display text-base font-bold text-white">
                User Accounts & Role-Based Permissions
              </h3>
              <p className="text-xs text-slate-400">
                Admins have full access (including Finalize Winner, Selection Certificate PDF export,
                archiving, user management, and backups). Editors can create/update draws, import
                entrants, and run provisional selections. Viewers have read-only access.
              </p>
            </div>
          </div>

          <form
            onSubmit={handleCreateUser}
            className="rounded-xl bg-slate-950/75 border border-slate-800 p-4 grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-5 gap-3 items-end"
          >
            <div>
              <label className="block text-[11px] text-slate-400 mb-1">Full Name</label>
              <input
                type="text"
                required
                value={newName}
                onChange={(e) => setNewName(e.target.value)}
                placeholder="Jane Doe"
                className="w-full min-h-[38px] rounded bg-slate-900 border border-slate-700 px-2.5 py-1.5 text-xs text-white"
              />
            </div>
            <div>
              <label className="block text-[11px] text-slate-400 mb-1">Email</label>
              <input
                type="email"
                required
                value={newEmail}
                onChange={(e) => setNewEmail(e.target.value)}
                placeholder="manager@drawmaster.local"
                className="w-full min-h-[38px] rounded bg-slate-900 border border-slate-700 px-2.5 py-1.5 text-xs text-white"
              />
            </div>
            <div>
              <label className="block text-[11px] text-slate-400 mb-1">Password (min 8)</label>
              <input
                type="password"
                required
                minLength={8}
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                placeholder="Min 8 characters"
                className="w-full min-h-[38px] rounded bg-slate-900 border border-slate-700 px-2.5 py-1.5 text-xs text-white"
              />
            </div>
            <div>
              <label className="block text-[11px] text-slate-400 mb-1">Role</label>
              <select
                value={newRole}
                onChange={(e) =>
                  setNewRole(e.target.value as 'sadmin' | 'admin' | 'editor' | 'viewer')
                }
                className="w-full min-h-[38px] rounded bg-slate-900 border border-slate-700 px-2.5 py-1.5 text-xs text-white"
              >
                {isSAdmin && <option value="sadmin">SAdmin</option>}
                <option value="admin">Admin</option>
                <option value="editor">Editor</option>
                <option value="viewer">Viewer</option>
              </select>
            </div>
            <button
              type="submit"
              disabled={creatingUser}
              className="sm:col-span-2 xl:col-span-1 min-h-[40px] betlink-blue-btn inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded text-xs font-bold cursor-pointer"
            >
              <UserPlus className="w-3.5 h-3.5" />
              {creatingUser ? 'Adding...' : 'Add User'}
            </button>
          </form>

          {issuedResetInfo && (
            <div className="rounded-xl bg-amber-950/60 border border-amber-400/40 p-3.5 text-xs text-amber-100 flex flex-wrap items-center justify-between gap-3">
              <div className="min-w-0">
                <p className="font-semibold text-amber-300 break-all">
                  One-time reset token issued for {issuedResetInfo.email}
                </p>
                <p className="mt-1 break-all">
                  Token:{' '}
                  <strong className="font-mono-tabular text-sm text-white select-all">
                    {issuedResetInfo.token}
                  </strong>{' '}
                  · Expires {formatDateTime(issuedResetInfo.expiresAt)}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setIssuedResetInfo(null)}
                className="min-h-[36px] px-2.5 py-1 rounded bg-slate-900 text-slate-200 hover:text-white cursor-pointer"
              >
                Dismiss
              </button>
            </div>
          )}

          <div className="md:hidden space-y-2.5">
            {users.map((user) => (
              <div
                key={user.id}
                className="betlink-card-subtle rounded-xl p-3.5 space-y-2.5 text-xs"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="font-semibold text-white break-words">{user.fullName}</p>
                    <p className="text-slate-300 break-all">{user.email}</p>
                  </div>
                  <span
                    className={`shrink-0 ${
                      user.isActive
                        ? 'text-emerald-300 font-semibold'
                        : 'text-red-300 font-semibold'
                    }`}
                  >
                    {user.isActive ? 'Active' : 'Deactivated'}
                  </span>
                </div>

                <div className="flex flex-wrap items-center gap-2 pt-1.5 border-t border-slate-800/80">
                  <select
                    value={user.role}
                    disabled={!isSAdmin && user.role === 'sadmin'}
                    onChange={(e) =>
                      handleChangeRole(
                        user,
                        e.target.value as 'sadmin' | 'admin' | 'editor' | 'viewer'
                      )
                    }
                    className="min-h-[40px] rounded bg-slate-900 border border-slate-700 px-2.5 py-1.5 text-xs text-white disabled:opacity-60"
                  >
                    {(isSAdmin || user.role === 'sadmin') && (
                      <option value="sadmin">SAdmin</option>
                    )}
                    <option value="admin">Admin</option>
                    <option value="editor">Editor</option>
                    <option value="viewer">Viewer</option>
                  </select>

                  {(isSAdmin || user.role !== 'sadmin') && (
                    <button
                      type="button"
                      onClick={() => handleIssueResetToken(user)}
                      className="min-h-[40px] px-2.5 py-1.5 rounded bg-sky-950 hover:bg-sky-900 border border-sky-500/30 text-sky-200 font-semibold cursor-pointer"
                    >
                      Reset Token
                    </button>
                  )}

                  {user.id !== currentUser.id && (isSAdmin || user.role !== 'sadmin') && (
                    <button
                      type="button"
                      onClick={() => handleToggleActive(user)}
                      className="min-h-[40px] px-2.5 py-1.5 rounded bg-slate-800 hover:bg-slate-700 text-slate-200 font-semibold cursor-pointer"
                    >
                      {user.isActive ? 'Deactivate' : 'Reactivate'}
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>

          <div className="hidden md:block overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-800 text-[11px] font-semibold text-slate-400">
                  <th className="py-2 pr-3">Name</th>
                  <th className="py-2 px-3">Email</th>
                  <th className="py-2 px-3">Role</th>
                  <th className="py-2 px-3">Status</th>
                  <th className="py-2 pl-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/70 text-xs">
                {users.map((user) => (
                  <tr key={user.id}>
                    <td className="py-2.5 pr-3 font-medium text-white">{user.fullName}</td>
                    <td className="py-2.5 px-3 text-slate-300">{user.email}</td>
                    <td className="py-2.5 px-3">
                      <select
                        value={user.role}
                        disabled={!isSAdmin && user.role === 'sadmin'}
                        onChange={(e) =>
                          handleChangeRole(
                            user,
                            e.target.value as 'sadmin' | 'admin' | 'editor' | 'viewer'
                          )
                        }
                        className="rounded bg-slate-900 border border-slate-700 px-2 py-1 text-xs text-white disabled:opacity-60"
                      >
                        {(isSAdmin || user.role === 'sadmin') && (
                          <option value="sadmin">SAdmin</option>
                        )}
                        <option value="admin">Admin</option>
                        <option value="editor">Editor</option>
                        <option value="viewer">Viewer</option>
                      </select>
                    </td>
                    <td className="py-2.5 px-3">
                      <span
                        className={
                          user.isActive
                            ? 'text-emerald-300 font-semibold'
                            : 'text-red-300 font-semibold'
                        }
                      >
                        {user.isActive ? 'Active' : 'Deactivated'}
                      </span>
                    </td>
                    <td className="py-2.5 pl-3 text-right">
                      <div className="inline-flex items-center gap-2">
                        {(isSAdmin || user.role !== 'sadmin') && (
                          <button
                            type="button"
                            onClick={() => handleIssueResetToken(user)}
                            className="px-2.5 py-1 rounded bg-sky-950 hover:bg-sky-900 border border-sky-500/30 text-sky-200 font-semibold cursor-pointer"
                          >
                            Reset Token
                          </button>
                        )}
                        {user.id !== currentUser.id && (isSAdmin || user.role !== 'sadmin') && (
                          <button
                            type="button"
                            onClick={() => handleToggleActive(user)}
                            className="px-2.5 py-1 rounded bg-slate-800 hover:bg-slate-700 text-slate-200 font-semibold cursor-pointer"
                          >
                            {user.isActive ? 'Deactivate' : 'Reactivate'}
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}
    </div>
  );
}
