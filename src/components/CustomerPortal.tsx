import { useCallback, useEffect, useState, type FormEvent } from 'react';
import {
  Award,
  Calendar,
  CircleCheck,
  Download,
  FileText,
  LogOut,
  Ticket,
  Trophy,
  UserCheck,
  X,
} from 'lucide-react';
import type { AuthUser, CustomerOverview, Draw } from '../types.ts';
import {
  ApiError,
  STATUS_BADGES,
  api,
  downloadFile,
  formatDate,
  formatDateTime,
  formatDrawDateDisplay,
  getCountdown,
  getNextDrawIso,
} from '../lib/api.ts';
import { BrandLogo } from './BrandLogo.tsx';
import { SmartPoster } from './SmartPoster.tsx';

interface CustomerPortalProps {
  currentUser: AuthUser;
  onLogout: () => void;
}

export function CustomerPortal({ currentUser, onLogout }: CustomerPortalProps) {
  const [activeTab, setActiveTab] = useState<'promotions' | 'entries' | 'results' | 'account'>(
    'promotions'
  );
  const [promoFilter, setPromoFilter] = useState<'all' | 'active' | 'upcoming' | 'draft'>('all');
  const [overview, setOverview] = useState<CustomerOverview | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const [enteringId, setEnteringId] = useState<string | null>(null);
  const [rulesModalDraw, setRulesModalDraw] = useState<Draw | null>(null);
  const [phone, setPhone] = useState('');
  const [marketingConsent, setMarketingConsent] = useState(false);
  const [savingProfile, setSavingProfile] = useState(false);
  const [exportingData, setExportingData] = useState(false);
  const [nowMs, setNowMs] = useState(() => Date.now());

  useEffect(() => {
    const id = setInterval(() => setNowMs(Date.now()), 1000);
    return () => clearInterval(id);
  }, []);

  const loadOverview = useCallback(async () => {
    setLoading(true);
    try {
      const data = await api.get<CustomerOverview>('/api/customer/overview');
      setOverview(data);
      setPhone(data.customer.phone || '');
      setMarketingConsent(data.customer.marketingConsent);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Failed to load customer portal');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadOverview();
  }, [loadOverview]);

  async function handleEnterPromotion(draw: Draw) {
    setError(null);
    setSuccess(null);
    setEnteringId(draw.id);
    try {
      const res = await api.post<{ entry: { externalRef: string } }>(
        `/api/customer/draws/${draw.id}/enter`
      );
      setSuccess(
        `Entry confirmed for "${draw.title}" · Ticket Reference: ${res.entry.externalRef}`
      );
      await loadOverview();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Unable to enter promotion');
    } finally {
      setEnteringId(null);
    }
  }

  async function handleSaveProfile(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setSuccess(null);
    setSavingProfile(true);
    try {
      await api.patch('/api/customer/profile', {
        phone: phone.trim() || undefined,
        marketingConsent,
      });
      setSuccess('Contact preferences updated and recorded.');
      await loadOverview();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Failed to update profile');
    } finally {
      setSavingProfile(false);
    }
  }

  async function handleExportPersonalData() {
    setError(null);
    setExportingData(true);
    try {
      await downloadFile('/api/customer/data-export', 'my_drawmaster_personal_data.json');
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Failed to export personal data');
    } finally {
      setExportingData(false);
    }
  }

  const nextPromo = overview?.promotions[0] ?? null;
  const countdown = getCountdown(getNextDrawIso(nextPromo, nowMs), nowMs);
  const myEligibleTickets =
    overview?.myEntries.reduce((sum, entry) => sum + (entry.eligible ? entry.ticketCount : 0), 0) ??
    0;

  return (
    <div className="min-h-screen betlink-canvas flex flex-col">
      <header className="border-b border-sky-500/20 bg-[#050C1D]/85 backdrop-blur-xs">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 py-4 flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-4">
            <BrandLogo size="md" subtitle="CUSTOMER PORTAL" />
            <div className="hidden sm:block h-8 w-px bg-slate-800" />
            <div className="hidden sm:block">
              <p className="text-sm font-semibold text-white">{currentUser.fullName}</p>
              <p className="text-xs text-slate-400 font-mono-tabular">
                {overview ? overview.customer.customerCode : currentUser.email}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-3">
            {overview && (
              <span
                className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-semibold ${
                  overview.customer.kycVerified
                    ? 'bg-emerald-950/80 text-emerald-300 border border-emerald-500/40'
                    : 'bg-amber-950/70 text-amber-300 border border-amber-500/35'
                }`}
              >
                <UserCheck className="w-3.5 h-3.5" />
                {overview.customer.kycVerified ? 'KYC Verified' : 'Standard Verified (18+)'}
              </span>
            )}
            <button
              type="button"
              onClick={onLogout}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-900 border border-slate-700 text-xs font-medium text-slate-200 hover:bg-red-950/50 hover:border-red-500/40 hover:text-red-200 cursor-pointer"
            >
              <LogOut className="w-3.5 h-3.5" />
              <span>Logout</span>
            </button>
          </div>
        </div>

        <div className="max-w-6xl mx-auto px-4 sm:px-6 flex items-center gap-1 overflow-x-auto">
          {(
            [
              {
                id: 'promotions',
                label: 'All Promotional Draws',
                count: overview?.promotions.length,
              },
              {
                id: 'entries',
                label: 'My Draw Entries',
                count: overview?.myEntries.length,
              },
              {
                id: 'results',
                label: 'Official Results',
                count: overview?.publicResults.length,
              },
              { id: 'account', label: 'Account & Privacy' },
            ] as Array<{
              id: 'promotions' | 'entries' | 'results' | 'account';
              label: string;
              count?: number;
            }>
          ).map((tab) => {
            const selected = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveTab(tab.id)}
                className={`px-4 py-3 text-xs sm:text-sm font-semibold border-b-2 transition-colors whitespace-nowrap flex items-center gap-2 cursor-pointer ${
                  selected
                    ? 'border-amber-400 text-white'
                    : 'border-transparent text-slate-400 hover:text-slate-200'
                }`}
              >
                <span>{tab.label}</span>
                {tab.count !== undefined && (
                  <span className="font-mono-tabular text-[11px] px-1.5 py-0.5 rounded bg-slate-800 text-sky-300">
                    {tab.count}
                  </span>
                )}
              </button>
            );
          })}
        </div>
      </header>

      <main className="flex-1 max-w-6xl w-full mx-auto px-4 sm:px-6 py-6 space-y-6">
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

        <section className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <div className="betlink-card rounded-2xl p-4">
            <p className="text-xs text-slate-400">Promotional Draws</p>
            <p className="font-display text-2xl font-extrabold text-white font-mono-tabular mt-1">
              {overview?.promotions.length ?? 0}
            </p>
          </div>
          <div className="betlink-card rounded-2xl p-4">
            <p className="text-xs text-slate-400">My Eligible Tickets</p>
            <p className="font-display text-2xl font-extrabold text-sky-300 font-mono-tabular mt-1">
              {myEligibleTickets}
            </p>
          </div>
          <div className="betlink-card rounded-2xl p-4">
            <p className="text-xs text-slate-400">
              {nextPromo ? `Next Draw · ${nextPromo.campaignCode}` : 'Next Scheduled Draw'}
            </p>
            <p className="font-display text-xl font-extrabold text-gold-3d font-mono-tabular mt-1">
              {nextPromo
                ? `${countdown.days}d : ${countdown.hours}h : ${countdown.minutes}m : ${countdown.seconds}s`
                : 'No upcoming draw'}
            </p>
          </div>
        </section>

        {loading && !overview ? (
          <div className="betlink-card rounded-2xl p-10 text-center text-sm text-slate-400">
            Loading your DRAWMASTER promotions and draw entries...
          </div>
        ) : (
          <>
            {activeTab === 'promotions' && (
              <section className="space-y-4">
                {overview && overview.promotions.length > 0 && (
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
                        overview.promotions.filter(
                          (p) => promoFilter === 'all' || p.status === promoFilter
                        ).length
                      }{' '}
                      campaigns shown
                    </span>
                  </div>
                )}

                {overview && overview.promotions.length === 0 ? (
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
                    {overview?.promotions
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
                                    <p className="text-xs font-semibold text-slate-400">Prize Pool</p>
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
                      Audited & Finalized Draw Winners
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

            {activeTab === 'account' && overview && (
              <section className="grid grid-cols-1 md:grid-cols-2 gap-5">
                <form onSubmit={handleSaveProfile} className="betlink-card rounded-2xl p-5 space-y-4">
                  <div className="flex items-center gap-2 text-white">
                    <UserCheck className="w-5 h-5 text-sky-400" />
                    <h2 className="font-display text-base font-bold">
                      Customer Profile & Contact Preferences
                    </h2>
                  </div>

                  <div className="grid grid-cols-2 gap-3 text-xs bg-slate-950/60 border border-slate-800 rounded-xl p-3">
                    <div>
                      <span className="text-slate-400 block">Customer Code</span>
                      <span className="text-sky-300 font-mono-tabular font-semibold">
                        {overview.customer.customerCode}
                      </span>
                    </div>
                    <div>
                      <span className="text-slate-400 block">Registered Email</span>
                      <span className="text-white truncate block">{overview.customer.email}</span>
                    </div>
                    <div>
                      <span className="text-slate-400 block">ID Number</span>
                      <span className="text-slate-200 font-mono-tabular">
                        {overview.customer.idNumber || 'Not provided'}
                      </span>
                    </div>
                    <div>
                      <span className="text-slate-400 block">Terms Accepted</span>
                      <span className="text-slate-200 font-mono-tabular">
                        {formatDate(overview.customer.termsAcceptedAt)}
                      </span>
                    </div>
                    <div>
                      <span className="text-slate-400 block">Privacy Policy</span>
                      <span className="text-slate-200 font-mono-tabular">
                        {formatDate(overview.customer.privacyAcceptedAt)}
                      </span>
                    </div>
                  </div>

                  <div>
                    <label
                      htmlFor="cust-phone"
                      className="block text-xs font-medium text-slate-300 mb-1.5"
                    >
                      Mobile Number
                    </label>
                    <input
                      id="cust-phone"
                      type="tel"
                      value={phone}
                      onChange={(e) => setPhone(e.target.value)}
                      placeholder="+27 82 000 0000"
                      className="w-full rounded-lg bg-slate-950/80 border border-slate-700/80 px-3.5 py-2 text-sm text-white focus:outline-none focus:border-sky-400"
                    />
                  </div>

                  <label className="flex items-start gap-2.5 text-xs text-slate-300 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={marketingConsent}
                      onChange={(e) => setMarketingConsent(e.target.checked)}
                      className="mt-0.5 rounded border-slate-600 bg-slate-900 text-sky-500"
                    />
                    <span>
                      Receive email notifications when new four-month promotional draws open.
                    </span>
                  </label>

                  <button
                    type="submit"
                    disabled={savingProfile}
                    className="betlink-gold-btn px-4 py-2 rounded-lg text-xs font-bold cursor-pointer disabled:opacity-60"
                  >
                    {savingProfile ? 'Saving...' : 'Save Preferences'}
                  </button>
                </form>

                <div className="betlink-card rounded-2xl p-5 flex flex-col justify-between gap-4">
                  <div className="space-y-2">
                    <div className="flex items-center gap-2 text-white">
                      <Calendar className="w-5 h-5 text-amber-400" />
                      <h2 className="font-display text-base font-bold">
                        Data Portability & Compliance
                      </h2>
                    </div>
                    <p className="text-sm text-slate-300">
                      Download a complete JSON export of your registered profile, consent
                      timestamps, and promotional draw entry history stored in our database.
                    </p>
                  </div>

                  <button
                    type="button"
                    disabled={exportingData}
                    onClick={handleExportPersonalData}
                    className="betlink-blue-btn px-4 py-2.5 rounded-lg text-xs font-bold inline-flex items-center justify-center gap-2 cursor-pointer disabled:opacity-60"
                  >
                    <Download className="w-4 h-4" />
                    <span>
                      {exportingData ? 'Preparing Export...' : 'Download My Personal Data (JSON)'}
                    </span>
                  </button>
                </div>
              </section>
            )}
          </>
        )}
      </main>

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
