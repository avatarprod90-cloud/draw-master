/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useCallback, useEffect, useState } from 'react';
import { CircleUserRound, Menu, Plus } from 'lucide-react';
import type {
  AdminSectionId,
  AuthStatus,
  AuthUser,
  CycleNotification,
  DashboardSummary,
  Draw,
  PublicEntryVerifyResult,
} from './types.ts';
import { ApiError, ROLE_LABELS, api, canEditRole, isAdminRole, setAuthToken } from './lib/api.ts';
import { AuthScreen, type AdminPortalTab } from './components/AuthScreen.tsx';
import { CustomerPortal } from './components/CustomerPortal.tsx';
import { CustomerDrawDetail } from './components/CustomerDrawDetail.tsx';
import { CreateEditDrawModal, NextCyclePreviewModal } from './components/DrawModals.tsx';
import { usePosterTheme } from './lib/posterTheme.ts';
import {
  AuditLogsView,
  CustomersView,
  DashboardView,
  DrawsListView,
  EntrantsView,
  HistoryView,
  ReportsView,
  ScheduleView,
  SettingsView,
  Sidebar,
  WinnersView,
} from './components/AdminSections.tsx';

const SECTION_HEADERS: Record<AdminSectionId, { title: string; subtitle: string }> = {
  dashboard: {
    title: 'Draw Management',
    subtitle: 'Manage your promotional draws, entrants, and four-month cycles',
  },
  draws: {
    title: 'All Promotional Draws',
    subtitle: 'Create, edit, publish, pause, complete, and archive draw campaigns',
  },
  schedule: {
    title: 'Four-Month Draw Schedule',
    subtitle: 'Cycle reminders, countdown windows, and next-cycle approvals',
  },
  entrants: {
    title: 'Entrants & Eligibility',
    subtitle: 'Import CSV or Excel spreadsheets and verify eligible ticket pools',
  },
  winners: {
    title: 'Winner Management',
    subtitle: 'CSPRNG auditable winner selection and administrator approval',
  },
  customers: {
    title: 'Customer Accounts & KYC',
    subtitle: 'Manage registered customer profiles, KYC verification, and eligibility standing',
  },
  reports: {
    title: 'Compliance & Analytics Reports',
    subtitle: 'Live PostgreSQL campaign metrics, four-month cycle analytics, and CSV/PDF exports',
  },
  history: {
    title: 'Permanent Draw History',
    subtitle: 'Immutable archive of completed campaigns, winners, and audit receipts',
  },
  audit: {
    title: 'Audit Logs',
    subtitle: 'Permanent trail of user actions, draw transitions, and backups',
  },
  settings: {
    title: 'Settings & Backups',
    subtitle: 'Role-based permissions, cycle lead times, and PostgreSQL JSON backup/restore',
  },
};

export default function App() {
  const [authStatus, setAuthStatus] = useState<AuthStatus | null>(null);
  const [currentUser, setCurrentUser] = useState<AuthUser | null>(null);
  const [verifiedEntryContext, setVerifiedEntryContext] = useState<PublicEntryVerifyResult | null>(
    null
  );
  const [adminSlideOpen, setAdminSlideOpen] = useState(false);
  const [adminPortalTab, setAdminPortalTab] = useState<AdminPortalTab>('punter');
  const [activeSection, setActiveSection] = useState<AdminSectionId>('dashboard');
  const [mobileOpen, setMobileOpen] = useState(false);

  const [dashboardSummary, setDashboardSummary] = useState<DashboardSummary | null>(null);
  const [draws, setDraws] = useState<Draw[]>([]);
  const [notifications, setNotifications] = useState<CycleNotification[]>([]);
  const [loadingWorkspace, setLoadingWorkspace] = useState(false);
  const [errorBanner, setErrorBanner] = useState<string | null>(null);
  const [successBanner, setSuccessBanner] = useState<string | null>(null);

  const [drawModalOpen, setDrawModalOpen] = useState(false);
  const [editingDraw, setEditingDraw] = useState<Draw | null>(null);
  const [viewingDraw, setViewingDraw] = useState<Draw | null>(null);
  const [nextCycleSourceDraw, setNextCycleSourceDraw] = useState<Draw | null>(null);
  const [creatingBackup, setCreatingBackup] = useState(false);
  const detailPosterTheme = usePosterTheme(viewingDraw?.posterUrl);

  const refreshAuthStatus = useCallback(async (withRetry = false) => {
    const maxAttempts = withRetry ? 8 : 1;
    let lastError: unknown = null;

    for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
      try {
        const status = await api.get<AuthStatus>('/api/auth/status');
        setAuthStatus(status);
        setErrorBanner(null);
        try {
          const me = await api.get<{ user: AuthUser }>('/api/auth/me');
          if (me?.user) {
            setCurrentUser(me.user);
          }
        } catch {
          // no active session cookie yet; user will sign in on AuthScreen
        }
        return;
      } catch (err) {
        lastError = err;
        const transient = !(err instanceof ApiError) || err.status === 502 || err.status === 503 || err.status === 0;
        if (!transient || attempt === maxAttempts) {
          break;
        }
        await new Promise((resolve) => setTimeout(resolve, 1500));
      }
    }

    setErrorBanner(
      lastError instanceof ApiError ? lastError.message : 'Unable to reach backend server'
    );
  }, []);

  useEffect(() => {
    refreshAuthStatus(true);
  }, [refreshAuthStatus]);

  const refreshWorkspace = useCallback(async () => {
    if (!currentUser || currentUser.role === 'customer') return;
    setLoadingWorkspace(true);
    try {
      const [summaryRes, drawsRes, notifRes] = await Promise.all([
        api.get<DashboardSummary>('/api/dashboard/summary'),
        api.get<{ draws: Draw[] }>('/api/draws'),
        api.get<{ notifications: CycleNotification[] }>('/api/schedule/notifications'),
      ]);
      setDashboardSummary(summaryRes);
      setDraws(drawsRes.draws);
      setNotifications(notifRes.notifications);
      if (viewingDraw) {
        const refreshed = drawsRes.draws.find((d) => d.id === viewingDraw.id);
        if (refreshed) setViewingDraw(refreshed);
      }
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        setAuthToken(null);
        setCurrentUser(null);
      } else {
        setErrorBanner(err instanceof ApiError ? err.message : 'Failed to load workspace data');
      }
    } finally {
      setLoadingWorkspace(false);
    }
  }, [currentUser, viewingDraw]);

  useEffect(() => {
    if (currentUser && currentUser.role !== 'customer') {
      refreshWorkspace();
    }
  }, [currentUser]); // eslint-disable-line react-hooks/exhaustive-deps

  async function handleLogout() {
    try {
      await api.post('/api/auth/logout');
    } catch {
      // ignore logout transport error
    }
    setAuthToken(null);
    setCurrentUser(null);
    setViewingDraw(null);
    setVerifiedEntryContext(null);
    setDashboardSummary(null);
    setDraws([]);
    setNotifications([]);
    setAdminPortalTab('punter');
    setAdminSlideOpen(true);
    refreshAuthStatus();
  }

  async function handleTransition(
    drawId: string,
    action: 'publish' | 'pause' | 'complete' | 'archive'
  ) {
    setErrorBanner(null);
    setSuccessBanner(null);
    try {
      const res = await api.post<{ draw: Draw }>(`/api/draws/${drawId}/${action}`);
      setSuccessBanner(`Draw "${res.draw.title}" updated to status: ${res.draw.status}.`);
      await refreshWorkspace();
    } catch (err) {
      setErrorBanner(err instanceof ApiError ? err.message : `Failed to ${action} draw`);
    }
  }

  async function handleDismissNotification(id: string) {
    setErrorBanner(null);
    try {
      await api.post(`/api/schedule/notifications/${id}/dismiss`);
      await refreshWorkspace();
    } catch (err) {
      setErrorBanner(err instanceof ApiError ? err.message : 'Failed to dismiss reminder');
    }
  }

  async function handleCreateBackup() {
    setErrorBanner(null);
    setSuccessBanner(null);
    setCreatingBackup(true);
    try {
      const res = await api.post<{ backup: { filename: string } }>('/api/backups');
      setSuccessBanner(`Database snapshot created: ${res.backup.filename}`);
      await refreshWorkspace();
    } catch (err) {
      setErrorBanner(err instanceof ApiError ? err.message : 'Backup failed');
    } finally {
      setCreatingBackup(false);
    }
  }

  if (!authStatus) {
    return (
      <div className="min-h-screen betlink-canvas flex items-center justify-center p-6">
        <div className="max-w-md w-full betlink-card rounded-2xl p-6 text-center space-y-4">
          <p className="font-display text-lg font-bold text-white">DRAWMASTER</p>
          <p className="text-sm text-slate-300">
            {errorBanner || 'Connecting to DRAWMASTER PostgreSQL database...'}
          </p>
          {errorBanner && (
            <button
              type="button"
              onClick={() => {
                setErrorBanner(null);
                refreshAuthStatus();
              }}
              className="betlink-gold-btn rounded-lg px-4 py-2 text-xs font-bold cursor-pointer"
            >
              Retry Connection
            </button>
          )}
        </div>
      </div>
    );
  }

  if (!currentUser || currentUser.role === 'customer') {
    return (
      <>
        <CustomerPortal
          currentUser={currentUser}
          verifiedEntry={verifiedEntryContext}
          onAuthenticated={(user, verifiedEntry) => {
            setVerifiedEntryContext(verifiedEntry ?? null);
            setCurrentUser(user);
            setErrorBanner(null);
          }}
          onOpenAdminLogin={(portal) => {
            setAdminPortalTab(portal);
            setAdminSlideOpen(true);
          }}
        />
        <AuthScreen
          open={adminSlideOpen}
          portalTab={adminPortalTab}
          onPortalTabChange={setAdminPortalTab}
          onClose={() => setAdminSlideOpen(false)}
          authStatus={authStatus}
          onAuthenticated={(user) => {
            setAdminSlideOpen(false);
            setViewingDraw(null);
            setVerifiedEntryContext(null);
            setCurrentUser(user);
            setActiveSection('dashboard');
            setErrorBanner(null);
          }}
          onPunterVerified={(user, verifiedEntry) => {
            setAdminSlideOpen(false);
            setVerifiedEntryContext(verifiedEntry);
            setCurrentUser(user);
            setErrorBanner(null);
          }}
          onRefreshStatus={refreshAuthStatus}
        />
      </>
    );
  }

  const canCreate = canEditRole(currentUser.role);
  const dueCyclesCount = notifications.filter(
    (n) => n.status === 'due' || n.status === 'previewed'
  ).length;
  const pendingWinnersCount = dashboardSummary?.metrics.pendingApprovals ?? 0;
  const headerInfo = viewingDraw
    ? {
        title: viewingDraw.title,
        subtitle: `${viewingDraw.campaignCode} · Promotional draw details, eligibility, and ticket entry`,
      }
    : SECTION_HEADERS[activeSection];

  const modals = (
    <>
      {drawModalOpen && (
        <CreateEditDrawModal
          existingDraw={editingDraw}
          onClose={() => {
            setDrawModalOpen(false);
            setEditingDraw(null);
          }}
          onSaved={async (savedDraw) => {
            setDrawModalOpen(false);
            setEditingDraw(null);
            if (viewingDraw?.id === savedDraw.id) {
              setViewingDraw(savedDraw);
            }
            setSuccessBanner(`Draw "${savedDraw.title}" (${savedDraw.campaignCode}) saved.`);
            await refreshWorkspace();
          }}
        />
      )}
      {nextCycleSourceDraw && (
        <NextCyclePreviewModal
          sourceDraw={nextCycleSourceDraw}
          onClose={() => setNextCycleSourceDraw(null)}
          onScheduled={async (scheduledDraw) => {
            setNextCycleSourceDraw(null);
            setSuccessBanner(
              `Cycle ${scheduledDraw.cycleIndex} (${scheduledDraw.cycleLabel}) scheduled as "${scheduledDraw.title}".`
            );
            await refreshWorkspace();
          }}
        />
      )}
    </>
  );

  return (
    <div
      style={
        viewingDraw
          ? {
              backgroundColor: detailPosterTheme.canvasBg,
              backgroundImage: detailPosterTheme.canvasGradient,
            }
          : undefined
      }
      className="min-h-screen betlink-canvas flex transition-colors duration-300"
    >
      <Sidebar
        activeSection={activeSection}
        onNavigate={(id) => {
          setViewingDraw(null);
          setActiveSection(id);
          setErrorBanner(null);
          setSuccessBanner(null);
        }}
        onLogout={handleLogout}
        userRole={currentUser.role}
        dueCyclesCount={dueCyclesCount}
        pendingWinnersCount={pendingWinnersCount}
        mobileOpen={mobileOpen}
        onCloseMobile={() => setMobileOpen(false)}
        posterTheme={viewingDraw ? detailPosterTheme : undefined}
      />

      <div className="flex-1 min-w-0 flex flex-col">
        <header
          style={
            viewingDraw
              ? {
                  backgroundColor: detailPosterTheme.headerBg,
                  borderColor: detailPosterTheme.headerBorder,
                }
              : undefined
          }
          className="sticky top-0 z-20 px-3 sm:px-6 lg:px-8 py-3 sm:py-4 border-b border-sky-500/15 bg-[#050C1D]/90 backdrop-blur-md flex items-center justify-between gap-2.5 sm:gap-4 transition-colors duration-300"
        >
          <div className="flex items-center gap-2.5 sm:gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileOpen(true)}
              aria-label="Open navigation menu"
              className="lg:hidden min-h-[40px] min-w-[40px] inline-flex items-center justify-center p-2 rounded-lg bg-slate-900 border border-slate-700 text-slate-200 cursor-pointer shrink-0"
            >
              <Menu className="w-5 h-5" />
            </button>
            <div className="min-w-0">
              <h1 className="font-display text-lg sm:text-xl lg:text-2xl font-bold text-white truncate">
                {headerInfo.title}
              </h1>
              <p className="text-[11px] sm:text-xs text-slate-400 truncate">{headerInfo.subtitle}</p>
            </div>
          </div>

          <div className="flex items-center gap-1.5 sm:gap-3 shrink-0">
            {canCreate && (
              <button
                type="button"
                onClick={() => {
                  setEditingDraw(null);
                  setDrawModalOpen(true);
                }}
                aria-label="Create New Draw"
                className="inline-flex betlink-gold-btn items-center justify-center gap-1.5 min-h-[40px] px-2.5 sm:px-3.5 py-2 rounded-lg text-xs font-bold whitespace-nowrap cursor-pointer"
              >
                <Plus className="w-4 h-4 shrink-0" />
                <span className="hidden sm:inline">Create New Draw</span>
                <span className="sm:hidden">New</span>
              </button>
            )}
            <div className="flex items-center gap-2.5 rounded-xl bg-slate-900/80 border border-slate-700/70 px-2.5 sm:px-3 py-1.5 min-h-[40px]">
              <CircleUserRound className="w-5 h-5 sm:w-6 sm:h-6 text-sky-400 shrink-0" />
              <div className="text-left hidden sm:block">
                <p className="text-xs font-semibold text-white leading-tight">
                  {currentUser.fullName}
                </p>
                <p className="text-[11px] text-amber-300 leading-tight">
                  {ROLE_LABELS[currentUser.role]}
                </p>
              </div>
            </div>
          </div>
        </header>

        <main className="flex-1 p-3 sm:p-6 lg:p-8 max-w-[1440px] w-full mx-auto space-y-4 sm:space-y-5 min-w-0">
          {errorBanner && (
            <div
              role="alert"
              className="rounded-xl bg-red-950/80 border border-red-500/40 px-3.5 sm:px-4 py-3 text-xs sm:text-sm text-red-200 flex items-start sm:items-center justify-between gap-3"
            >
              <span className="min-w-0 break-words">{errorBanner}</span>
              <button
                type="button"
                onClick={() => setErrorBanner(null)}
                className="text-xs font-semibold text-red-300 hover:text-white cursor-pointer shrink-0 py-0.5"
              >
                Dismiss
              </button>
            </div>
          )}

          {successBanner && (
            <div className="rounded-xl bg-emerald-950/75 border border-emerald-500/40 px-3.5 sm:px-4 py-3 text-xs sm:text-sm text-emerald-200 flex items-start sm:items-center justify-between gap-3">
              <span className="min-w-0 break-words">{successBanner}</span>
              <button
                type="button"
                onClick={() => setSuccessBanner(null)}
                className="text-xs font-semibold text-emerald-300 hover:text-white cursor-pointer shrink-0 py-0.5"
              >
                Dismiss
              </button>
            </div>
          )}

          {viewingDraw ? (
            <CustomerDrawDetail
              key={viewingDraw.id}
              draw={viewingDraw}
              currentUser={currentUser}
              posterTheme={detailPosterTheme}
              onBack={() => setViewingDraw(null)}
              onAuthenticated={() => {}}
              onRefreshOverview={refreshWorkspace}
              onViewMyEntries={() => {
                setViewingDraw(null);
                setActiveSection('entrants');
              }}
              adminControls={{
                userRole: currentUser.role,
                onEdit: (draw) => {
                  setEditingDraw(draw);
                  setDrawModalOpen(true);
                },
                onTransition: handleTransition,
                onPreviewNextCycle: (draw) => setNextCycleSourceDraw(draw),
              }}
            />
          ) : (
            <>
              {activeSection === 'dashboard' && (
                <DashboardView
                  summary={dashboardSummary}
                  draws={draws}
                  loading={loadingWorkspace}
                  userRole={currentUser.role}
                  onNavigate={setActiveSection}
                  onCreateDraw={() => {
                    setEditingDraw(null);
                    setDrawModalOpen(true);
                  }}
                  onViewDraw={(draw) => setViewingDraw(draw)}
                  onPreviewNextCycle={(draw) => setNextCycleSourceDraw(draw)}
                  onCreateBackup={handleCreateBackup}
                  creatingBackup={creatingBackup}
                />
              )}

              {activeSection === 'draws' && (
                <DrawsListView
                  draws={draws}
                  userRole={currentUser.role}
                  onCreateDraw={() => {
                    setEditingDraw(null);
                    setDrawModalOpen(true);
                  }}
                  onViewDraw={(draw) => setViewingDraw(draw)}
                  onEditDraw={(draw) => {
                    setEditingDraw(draw);
                    setDrawModalOpen(true);
                  }}
                  onTransition={handleTransition}
                  onPreviewNextCycle={(draw) => setNextCycleSourceDraw(draw)}
                />
              )}

              {activeSection === 'schedule' && (
                <ScheduleView
                  draws={draws}
                  notifications={notifications}
                  userRole={currentUser.role}
                  onPreviewNextCycle={(draw) => setNextCycleSourceDraw(draw)}
                  onDismissNotification={handleDismissNotification}
                />
              )}

              {activeSection === 'entrants' && (
                <EntrantsView
                  draws={draws}
                  userRole={currentUser.role}
                  onRefreshDashboard={refreshWorkspace}
                />
              )}

              {activeSection === 'winners' && (
                <WinnersView
                  draws={draws}
                  userRole={currentUser.role}
                  onRefreshDashboard={refreshWorkspace}
                />
              )}

              {activeSection === 'customers' && isAdminRole(currentUser.role) && <CustomersView />}

              {activeSection === 'reports' && <ReportsView userRole={currentUser.role} />}

              {activeSection === 'history' && (
                <HistoryView
                  userRole={currentUser.role}
                  onTransition={(id, action) => handleTransition(id, action)}
                />
              )}

              {activeSection === 'audit' && <AuditLogsView />}

              {activeSection === 'settings' && (
                <SettingsView currentUser={currentUser} onRefreshDashboard={refreshWorkspace} />
              )}
            </>
          )}
        </main>
      </div>

      {modals}
    </div>
  );
}
