import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type ChangeEvent,
  type FormEvent,
} from 'react';
import jsQR from 'jsqr';
import {
  ArrowLeft,
  ArrowRight,
  Award,
  Calendar,
  Camera,
  CameraOff,
  CircleCheck,
  Clock,
  FileText,
  House,
  ImageUp,
  Layers,
  Menu,
  QrCode,
  Ticket,
  Trophy,
  UserCheck,
  Wallet,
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
import { CustomerDrawDetail } from './CustomerDrawDetail.tsx';
import { SmartPoster } from './SmartPoster.tsx';
import { usePosterTheme } from '../lib/posterTheme.ts';
import { TicketPackVisual } from './TicketPackVisual.tsx';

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

const BARCODE_FORMATS = [
  'qr_code',
  'code_128',
  'code_39',
  'ean_13',
  'ean_8',
  'upc_a',
  'upc_e',
  'itf',
];

interface BarcodeDetectorInstance {
  detect(
    source: HTMLVideoElement | HTMLImageElement | HTMLCanvasElement
  ): Promise<Array<{ rawValue?: string }>>;
}

async function decodeBarcodeFromSource(
  source: HTMLVideoElement | HTMLImageElement,
  canvas: HTMLCanvasElement
): Promise<string | null> {
  const win = window as unknown as {
    BarcodeDetector?: new (opts: { formats: string[] }) => BarcodeDetectorInstance;
  };
  if (typeof win.BarcodeDetector === 'function') {
    try {
      const detector = new win.BarcodeDetector({ formats: BARCODE_FORMATS });
      const results = await detector.detect(source);
      const hit = results.find((item) => Boolean(item.rawValue?.trim()));
      if (hit?.rawValue) return hit.rawValue.trim();
    } catch {
      // fall through to jsQR
    }
  }

  const width =
    source instanceof HTMLVideoElement
      ? source.videoWidth
      : source instanceof HTMLImageElement
        ? source.naturalWidth
        : 0;
  const height =
    source instanceof HTMLVideoElement
      ? source.videoHeight
      : source instanceof HTMLImageElement
        ? source.naturalHeight
        : 0;
  if (!width || !height) return null;

  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) return null;
  ctx.drawImage(source, 0, 0, width, height);
  const imageData = ctx.getImageData(0, 0, width, height);
  return (
    jsQR(imageData.data, imageData.width, imageData.height, {
      inversionAttempts: 'dontInvert',
    })?.data?.trim() || null
  );
}

function isDrawJoinable(status: DrawStatus): boolean {
  return !['completed', 'archived', 'paused'].includes(status);
}

function getDrawEntryBadge(promo: Draw): { label: string; value: string } {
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

interface CustomerPortalProps {
  currentUser: AuthUser | null;
  verifiedEntry?: PublicEntryVerifyResult | null;
  onAuthenticated: (user: AuthUser, verifiedEntry?: PublicEntryVerifyResult) => void;
  onOpenAdminLogin?: (portal: 'punter' | 'sadmin' | 'admin') => void;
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
  const [rulesModalDraw, setRulesModalDraw] = useState<Draw | null>(null);
  const [detailDrawId, setDetailDrawId] = useState<string | null>(null);
  const [detailInitialMode, setDetailInitialMode] = useState<'scan' | 'buy'>('buy');
  const [slideIndex, setSlideIndex] = useState(0);
  const [slidePaused, setSlidePaused] = useState(false);
  const [nowMs, setNowMs] = useState(() => Date.now());

  const [joinModalOpen, setJoinModalOpen] = useState(false);
  const [joinMode, setJoinMode] = useState<'scan' | 'buy'>('scan');
  const [selectedJoinDrawId, setSelectedJoinDrawId] = useState('');

  const [scanCode, setScanCode] = useState('');
  const [scanVerifying, setScanVerifying] = useState(false);
  const [scanError, setScanError] = useState<string | null>(null);
  const [scanResult, setScanResult] = useState<PublicEntryVerifyResult | null>(null);
  const [cameraActive, setCameraActive] = useState(false);
  const [scanWarning, setScanWarning] = useState<string | null>(null);
  const [scanInfo, setScanInfo] = useState<string | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const pollRef = useRef<number | null>(null);

  const [buyTicketCount, setBuyTicketCount] = useState(1);
  const [buyFullName, setBuyFullName] = useState('');
  const [buyPhone, setBuyPhone] = useState('');
  const [buyingTicket, setBuyingTicket] = useState(false);
  const [buyError, setBuyError] = useState<string | null>(null);
  const [buyReceipt, setBuyReceipt] = useState<{
    externalRef: string;
    ticketCount: number;
    drawTitle: string;
    campaignCode: string;
  } | null>(null);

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
    if (slideshowDraws.length <= 1 || slidePaused) return;
    const id = setInterval(() => {
      setSlideIndex((prev) => (prev + 1) % slideshowDraws.length);
    }, 6000);
    return () => clearInterval(id);
  }, [slideshowDraws.length, slidePaused]);

  const joinableDraws = promotions.filter((d) => isDrawJoinable(d.status));
  const selectedJoinDraw =
    joinableDraws.find((d) => d.id === selectedJoinDrawId) ?? joinableDraws[0] ?? null;

  const stopCamera = useCallback(() => {
    if (pollRef.current !== null) {
      window.clearInterval(pollRef.current);
      pollRef.current = null;
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((track) => track.stop());
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
    setCameraActive(false);
  }, []);

  const closeJoinModal = useCallback(() => {
    stopCamera();
    setJoinModalOpen(false);
  }, [stopCamera]);

  useEffect(() => {
    return () => {
      stopCamera();
    };
  }, [stopCamera]);

  useEffect(() => {
    if (!joinModalOpen && !rulesModalDraw) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (rulesModalDraw) setRulesModalDraw(null);
        else if (joinModalOpen) closeJoinModal();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [joinModalOpen, rulesModalDraw, closeJoinModal]);

  function openDrawDetail(draw: Draw, mode: 'scan' | 'buy' = 'buy') {
    stopCamera();
    setJoinModalOpen(false);
    setRulesModalDraw(null);
    setDetailInitialMode(mode);
    setDetailDrawId(draw.id);
    setError(null);
    setSuccess(null);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  function openJoinModal(draw?: Draw, mode: 'scan' | 'buy' = 'scan') {
    const target = draw && isDrawJoinable(draw.status) ? draw : joinableDraws[0] ?? null;
    stopCamera();
    setSelectedJoinDrawId(target?.id ?? '');
    setJoinMode(mode);
    setScanCode('');
    setScanError(null);
    setScanResult(null);
    setScanWarning(null);
    setScanInfo(null);
    setBuyTicketCount(1);
    setBuyError(null);
    setBuyReceipt(null);
    if (
      currentUser &&
      currentUser.role === 'customer' &&
      !currentUser.fullName.startsWith('Punter (') &&
      currentUser.fullName !== 'Verified Punter'
    ) {
      setBuyFullName(currentUser.fullName);
    } else {
      setBuyFullName('');
    }
    if (overview?.customer.phone) {
      setBuyPhone(overview.customer.phone);
    } else {
      setBuyPhone('');
    }
    setJoinModalOpen(true);
  }

  const verifyScannedCode = useCallback(
    async (rawCode: string) => {
      const normalized = rawCode.trim().toUpperCase();
      if (!normalized) {
        setScanError('Please scan or enter a voucher code or ticket reference.');
        return;
      }
      setScanError(null);
      setScanResult(null);
      setScanVerifying(true);
      try {
        const res = await api.post<PublicEntryVerifyResult>('/api/public/verify-entry', {
          code: normalized,
          drawId: selectedJoinDraw?.id || undefined,
        });
        stopCamera();
        setScanResult(res);
        if (res.token && res.user) {
          setAuthToken(res.token);
          onAuthenticated(res.user, res);
          setSuccess(
            `Joined "${res.drawTitle}" (${res.campaignCode}) via ${res.kind === 'voucher' ? 'voucher' : 'ticket'} ${res.code}.`
          );
          await loadOverview();
        }
      } catch (err) {
        setScanError(err instanceof ApiError ? err.message : 'Verification failed');
      } finally {
        setScanVerifying(false);
      }
    },
    [selectedJoinDraw?.id, stopCamera, onAuthenticated, loadOverview]
  );

  async function handleStartCamera() {
    setScanWarning(null);
    setScanInfo(null);
    setScanError(null);
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      setScanWarning(
        'Live camera access is unavailable in this browser context. Upload a ticket/voucher photo or enter the code below.'
      );
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: { ideal: 'environment' } },
        audio: false,
      });
      streamRef.current = stream;
      setCameraActive(true);
      requestAnimationFrame(() => {
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          videoRef.current.play().catch(() => {});
        }
      });
      if (pollRef.current !== null) {
        window.clearInterval(pollRef.current);
      }
      pollRef.current = window.setInterval(async () => {
        const video = videoRef.current;
        const canvas = canvasRef.current;
        if (!video || !canvas || video.readyState < 2 || scanVerifying) return;
        const detected = await decodeBarcodeFromSource(video, canvas);
        if (detected) {
          const upper = detected.toUpperCase();
          setScanCode(upper);
          setScanInfo(`Detected code: ${upper}`);
          stopCamera();
          await verifyScannedCode(upper);
        }
      }, 350);
    } catch (err) {
      setScanWarning(
        err instanceof Error
          ? `Camera unavailable (${err.message}). Upload an image or enter the code manually.`
          : 'Camera permission denied. Upload an image or enter the code manually.'
      );
      stopCamera();
    }
  }

  async function handleImageScan(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setScanWarning(null);
    setScanError(null);
    setScanInfo('Scanning image...');
    const objUrl = URL.createObjectURL(file);
    try {
      const img = new Image();
      await new Promise<void>((resolve, reject) => {
        img.onload = () => resolve();
        img.onerror = () => reject(new Error('Unable to read uploaded image'));
        img.src = objUrl;
      });
      const detected = await decodeBarcodeFromSource(
        img,
        canvasRef.current || document.createElement('canvas')
      );
      if (detected) {
        const upper = detected.toUpperCase();
        setScanCode(upper);
        setScanInfo(`Detected code: ${upper}`);
        await verifyScannedCode(upper);
      } else {
        setScanInfo(null);
        setScanWarning(
          'No QR code or barcode was detected in that image. Try a clearer photo or enter the code manually.'
        );
      }
    } catch (err) {
      setScanInfo(null);
      setScanWarning(err instanceof Error ? err.message : 'Image scan failed');
    } finally {
      URL.revokeObjectURL(objUrl);
    }
  }

  async function handleVerifyEntry(e: FormEvent) {
    e.preventDefault();
    await verifyScannedCode(scanCode);
  }

  async function handleBuyTicketSubmit(e: FormEvent) {
    e.preventDefault();
    if (!selectedJoinDraw) {
      setBuyError('Please select a promotional draw to join.');
      return;
    }
    setBuyError(null);
    setBuyReceipt(null);
    setBuyingTicket(true);
    const count = Math.min(100, Math.max(1, Math.floor(Number(buyTicketCount) || 1)));
    const payload = {
      ticketCount: count,
      fullName: buyFullName.trim() || undefined,
      phone: buyPhone.trim() || undefined,
    };

    try {
      if (currentUser?.role === 'customer') {
        const res = await api.post<{ entry: { externalRef: string; ticketCount: number } }>(
          `/api/customer/draws/${selectedJoinDraw.id}/enter`,
          payload
        );
        setBuyReceipt({
          externalRef: res.entry.externalRef,
          ticketCount: res.entry.ticketCount,
          drawTitle: selectedJoinDraw.title,
          campaignCode: selectedJoinDraw.campaignCode,
        });
        setSuccess(
          `Ticket confirmed for "${selectedJoinDraw.title}" · Reference: ${res.entry.externalRef} (${res.entry.ticketCount} total)`
        );
        await loadOverview();
      } else {
        const res = await api.post<{
          entry: { externalRef: string; ticketCount: number };
          token: string;
          user: AuthUser;
        }>(`/api/public/draws/${selectedJoinDraw.id}/enter`, payload);
        setAuthToken(res.token);
        onAuthenticated(res.user);
        setBuyReceipt({
          externalRef: res.entry.externalRef,
          ticketCount: res.entry.ticketCount,
          drawTitle: selectedJoinDraw.title,
          campaignCode: selectedJoinDraw.campaignCode,
        });
        setSuccess(
          `Ticket confirmed for "${selectedJoinDraw.title}" · Reference: ${res.entry.externalRef} (${res.entry.ticketCount} total)`
        );
        await loadOverview();
      }
    } catch (err) {
      setBuyError(err instanceof ApiError ? err.message : 'Unable to purchase ticket');
    } finally {
      setBuyingTicket(false);
    }
  }

  const safeSlideIndex = slideshowDraws.length > 0 ? slideIndex % slideshowDraws.length : 0;
  const activeSlide = slideshowDraws[safeSlideIndex] ?? null;
  const activeBillboardUrl = activeSlide ? getDashboardBillboardUrl(activeSlide) : null;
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
  const detailDraw = detailDrawId ? promotions.find((d) => d.id === detailDrawId) ?? null : null;
  const detailPosterTheme = usePosterTheme(detailDraw?.posterUrl);
  const headerInfo = detailDraw
    ? {
        title: detailDraw.title,
        subtitle: `${detailDraw.campaignCode} · Promotional draw details, eligibility, and ticket entry`,
      }
    : CUSTOMER_SECTION_HEADERS[activeTab];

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

  const navigateTab = useCallback(
    (nextTab: CustomerTabId) => {
      setDetailDrawId(null);
      if (nextTab !== activeTab) {
        setActiveTab(nextTab);
      }
    },
    [activeTab]
  );

  const handleSelectNav = (id: CustomerTabId) => {
    setDetailDrawId(null);
    navigateTab(id);
    setMobileOpen(false);
  };

  const handleBack = () => {
    setMobileOpen(false);
    if (onOpenAdminLogin) {
      onOpenAdminLogin('punter');
      return;
    }
    window.history.back();
  };

  const sidebarContent = (
    <div
      style={
        detailDraw
          ? { backgroundColor: detailPosterTheme.sidebarBg, borderColor: detailPosterTheme.headerBorder }
          : undefined
      }
      className="flex flex-col h-full bg-[#060E21] border-r border-sky-500/20 text-slate-200 transition-colors duration-300"
    >
      <div
        style={detailDraw ? { borderColor: detailPosterTheme.headerBorder } : undefined}
        className="px-4 sm:px-5 py-4 sm:py-5 flex items-center justify-between gap-2 border-b border-sky-500/15"
      >
        <BrandLogo size="md" subtitle="PUNTER PORTAL" />
        <button
          type="button"
          onClick={() => setMobileOpen(false)}
          aria-label="Close navigation menu"
          className="lg:hidden min-h-[40px] min-w-[40px] inline-flex items-center justify-center p-2 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800/70 shrink-0"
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
              style={
                active && detailDraw
                  ? { backgroundImage: detailPosterTheme.activeChipBg }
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
                    !active && detailDraw ? { color: detailPosterTheme.primarySoft } : undefined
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
            onClick={handleBack}
            className="w-full min-h-[44px] flex items-center gap-3 px-3.5 py-2.5 rounded-lg text-sm font-medium text-slate-300 hover:bg-slate-800/70 hover:text-white transition-colors cursor-pointer"
          >
            <ArrowLeft
              style={detailDraw ? { color: detailPosterTheme.primarySoft } : undefined}
              className="w-4 h-4 shrink-0 text-sky-400/90"
            />
            <span>Back</span>
          </button>
        </div>
      </nav>

      <div
        style={detailDraw ? { borderColor: detailPosterTheme.headerBorder } : undefined}
        className="p-4 border-t border-sky-500/15 bg-gradient-to-t from-black/30 to-transparent"
      >
        <div className="rounded-xl betlink-gold-ring bg-gradient-to-br from-black/40 to-slate-950/90 p-3.5 text-center">
          <p className="font-display text-sm font-extrabold tracking-widest text-gold-3d">
            PLAY · BET · WIN
          </p>
          <p className="text-[11px] text-slate-400 mt-0.5">Four-Month Promotional Draw Suite</p>
        </div>
      </div>
    </div>
  );

  return (
    <div
      style={
        detailDraw
          ? {
              backgroundColor: detailPosterTheme.canvasBg,
              backgroundImage: detailPosterTheme.canvasGradient,
            }
          : undefined
      }
      className="min-h-screen betlink-canvas flex transition-colors duration-300"
    >
      <aside className="hidden lg:block fixed inset-y-0 left-0 z-30 w-64">{sidebarContent}</aside>
      <div className="hidden lg:block w-64 shrink-0" aria-hidden="true" />
      {mobileOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div
            className="fixed inset-0 bg-black/70 backdrop-blur-xs"
            onClick={() => setMobileOpen(false)}
            aria-hidden="true"
          />
          <aside className="relative w-72 max-w-[85vw] h-full z-10">{sidebarContent}</aside>
        </div>
      )}

      <div className="flex-1 min-w-0 flex flex-col">
        <header
          style={
            detailDraw
              ? {
                  backgroundColor: detailPosterTheme.headerBg,
                  borderColor: detailPosterTheme.headerBorder,
                }
              : undefined
          }
          className="sticky top-0 z-20 px-3 sm:px-6 lg:px-8 py-3 sm:py-4 border-b border-sky-500/15 bg-[#050C1D]/90 backdrop-blur-md flex items-center justify-between gap-2 sm:gap-4 transition-colors duration-300"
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

          <div className="flex items-center gap-2 sm:gap-3 shrink-0">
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
            <div
              style={
                detailDraw
                  ? {
                      backgroundImage: detailPosterTheme.pillBg,
                      borderColor: detailPosterTheme.pillBorder,
                      boxShadow: detailPosterTheme.pillShadow,
                    }
                  : undefined
              }
              className="rounded-xl border border-sky-400/55 bg-gradient-to-b from-[#0C214A] via-[#061332] to-[#081A3D] px-2.5 sm:px-3.5 py-1.5 sm:py-2 min-h-[40px] flex items-center gap-1.5 sm:gap-2 whitespace-nowrap shrink-0 shadow-[inset_0_1px_0_rgba(125,211,252,0.35),0_0_16px_rgba(14,165,233,0.18)]"
            >
              <Wallet
                style={detailDraw ? { color: detailPosterTheme.accentText } : undefined}
                className="w-4 h-4 text-yellow-400 shrink-0"
              />
              <span className="hidden min-[380px]:inline text-[11px] sm:text-xs font-semibold text-white">
                Balance:
              </span>
              <span
                style={detailDraw ? { color: detailPosterTheme.accentText } : undefined}
                className="font-mono-tabular text-xs sm:text-base font-extrabold text-yellow-400 tracking-tight"
              >
                R0.00
              </span>
            </div>
          </div>
        </header>

        <main className="flex-1 p-3 sm:p-6 lg:p-8 max-w-[1440px] w-full mx-auto space-y-4 sm:space-y-5 min-w-0">
          {error && (
            <div
              role="alert"
              className="rounded-xl bg-red-950/80 border border-red-500/40 px-3.5 sm:px-4 py-3 text-xs sm:text-sm text-red-200 flex items-start sm:items-center justify-between gap-3"
            >
              <span className="min-w-0 break-words">{error}</span>
              <button
                type="button"
                onClick={() => setError(null)}
                className="text-xs font-semibold text-red-300 hover:text-white cursor-pointer shrink-0 py-0.5"
              >
                Dismiss
              </button>
            </div>
          )}

          {success && (
            <div className="rounded-xl bg-emerald-950/75 border border-emerald-500/40 px-3.5 sm:px-4 py-3 text-xs sm:text-sm text-emerald-200 flex items-start sm:items-center justify-between gap-3">
              <span className="min-w-0 break-words">{success}</span>
              <button
                type="button"
                onClick={() => setSuccess(null)}
                className="text-xs font-semibold text-emerald-300 hover:text-white cursor-pointer shrink-0 py-0.5"
              >
                Dismiss
              </button>
            </div>
          )}

          {loading && !overview ? (
            <div className="betlink-card rounded-2xl p-8 sm:p-10 text-center text-sm text-slate-400">
              Loading your DRAWMASTER promotions and draw entries...
            </div>
          ) : detailDraw ? (
            <CustomerDrawDetail
              key={detailDraw.id}
              draw={detailDraw}
              currentUser={currentUser}
              initialJoinMode={detailInitialMode}
              posterTheme={detailPosterTheme}
              onBack={() => setDetailDrawId(null)}
              onAuthenticated={onAuthenticated}
              onRefreshOverview={loadOverview}
              onViewMyEntries={() => {
                setDetailDrawId(null);
                setActiveTab('entries');
              }}
            />
          ) : (
            <>
              {activeTab === 'dashboard' && (
                <div className="space-y-5 sm:space-y-6">
                  <section className="grid grid-cols-1 min-[360px]:grid-cols-2 xl:grid-cols-4 gap-3 sm:gap-4">
                    <div className="betlink-card rounded-2xl p-3 sm:p-4 flex items-center gap-2.5 sm:gap-4 min-w-0">
                      <div className="w-10 h-10 sm:w-12 sm:h-12 rounded-xl bg-sky-500/15 border border-sky-400/30 flex items-center justify-center shrink-0">
                        <Calendar className="w-5 h-5 sm:w-6 sm:h-6 text-sky-400" />
                      </div>
                      <div className="min-w-0">
                        <p className="font-mono-tabular text-xl sm:text-2xl font-bold text-white leading-tight">
                          {String(promotions.length).padStart(2, '0')}
                        </p>
                        <p className="text-[11px] sm:text-xs text-slate-400 leading-snug">
                          Promotional Draws · {activeUpcomingCount} live
                        </p>
                      </div>
                    </div>

                    <div className="betlink-card rounded-2xl p-3 sm:p-4 flex items-center gap-2.5 sm:gap-4 min-w-0">
                      <div className="w-10 h-10 sm:w-12 sm:h-12 rounded-xl bg-emerald-500/15 border border-emerald-400/30 flex items-center justify-center shrink-0">
                        <Ticket className="w-5 h-5 sm:w-6 sm:h-6 text-emerald-400" />
                      </div>
                      <div className="min-w-0">
                        <p className="font-mono-tabular text-xl sm:text-2xl font-bold text-white leading-tight">
                          {myEligibleTickets}
                        </p>
                        <p className="text-[11px] sm:text-xs text-slate-400 leading-snug">
                          My Eligible Tickets
                        </p>
                      </div>
                    </div>

                    <div className="betlink-card rounded-2xl p-3 sm:p-4 flex items-center gap-2.5 sm:gap-4 min-w-0">
                      <div className="w-10 h-10 sm:w-12 sm:h-12 rounded-xl bg-amber-500/15 betlink-gold-ring flex items-center justify-center shrink-0">
                        <Trophy className="w-5 h-5 sm:w-6 sm:h-6 text-[#f6ca45]" />
                      </div>
                      <div className="min-w-0">
                        <p className="font-mono-tabular text-xl sm:text-2xl font-bold text-white leading-tight">
                          {overview?.myEntries.length ?? 0}
                        </p>
                        <p className="text-[11px] sm:text-xs text-slate-400 leading-snug">
                          My Draw Entries
                        </p>
                      </div>
                    </div>

                    <div className="betlink-card rounded-2xl p-3 sm:p-4 flex items-center gap-2.5 sm:gap-4 min-w-0">
                      <div className="w-10 h-10 sm:w-12 sm:h-12 rounded-xl bg-purple-500/15 border border-purple-400/30 flex items-center justify-center shrink-0">
                        <Award className="w-5 h-5 sm:w-6 sm:h-6 text-purple-400" />
                      </div>
                      <div className="min-w-0">
                        <p className="font-mono-tabular text-xl sm:text-2xl font-bold text-white leading-tight">
                          {String(overview?.publicResults.length ?? 0).padStart(2, '0')}
                        </p>
                        <p className="text-[11px] sm:text-xs text-slate-400 leading-snug">
                          Published Winners
                        </p>
                      </div>
                    </div>
                  </section>

                  <section className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-stretch">
                    <div
                      className="lg:col-span-8 betlink-card betlink-gold-ring rounded-2xl overflow-hidden flex flex-col min-w-0"
                      onMouseEnter={() => setSlidePaused(true)}
                      onMouseLeave={() => setSlidePaused(false)}
                    >
                      <div className="px-3.5 sm:px-5 py-3 sm:py-3.5 border-b border-slate-800/80 bg-[#050C1D]/90 flex items-center justify-between gap-3 flex-wrap">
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
                              onClick={() => openDrawDetail(activeSlide, 'buy')}
                              aria-label={`Select and buy ticket for ${activeSlide.title}`}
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

                          <div className="px-3 sm:px-5 py-2 bg-[#050C1D]/90 flex items-center justify-center gap-1 flex-wrap">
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
                                  className={`block h-2 rounded-full transition-all ${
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
                        <div className="p-5 sm:p-6">
                          <h2 className="font-display text-xl sm:text-3xl font-extrabold text-white tracking-tight">
                            Promotional Draws Showcase
                          </h2>
                          <p className="text-sm text-slate-300 mt-1.5 max-w-xl">
                            No promotional draws available right now. Check back soon for upcoming
                            campaigns and prize pools.
                          </p>
                        </div>
                      )}
                    </div>

                    <div className="lg:col-span-4 betlink-card rounded-2xl p-4 sm:p-5 flex flex-col justify-between">
                      <div>
                        <div className="flex items-center justify-between gap-2">
                          <div className="flex items-center gap-2 text-amber-300">
                            <Clock className="w-5 h-5 shrink-0" />
                            <h3 className="font-display text-base font-bold text-white">Next Draw</h3>
                          </div>
                          {countdownTarget && (
                            <span className="text-[11px] font-mono-tabular text-sky-300 truncate max-w-[140px]">
                              {countdownTarget.campaignCode}
                            </span>
                          )}
                        </div>

                        <div className="mt-4 grid grid-cols-4 gap-1.5 sm:gap-2 text-center bg-slate-950/75 border border-sky-500/20 rounded-xl p-2.5 sm:p-3">
                          <div>
                            <p className="font-mono-tabular text-xl sm:text-2xl lg:text-lg xl:text-2xl font-bold text-white">
                              {countdown.days}
                            </p>
                            <p className="text-[11px] text-slate-400">Days</p>
                          </div>
                          <div>
                            <p className="font-mono-tabular text-xl sm:text-2xl lg:text-lg xl:text-2xl font-bold text-white">
                              {countdown.hours}
                            </p>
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
                              <span className="px-2 py-0.5 rounded bg-amber-500/15 border border-amber-400/35 text-amber-300 font-semibold truncate">
                                {countdownTarget.drawType}
                              </span>
                            </div>
                            <div className="flex items-center justify-between gap-2">
                              <span className="text-slate-400 shrink-0">Draw Date:</span>
                              <span className="font-mono-tabular font-semibold text-white text-right">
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

                  <section className="betlink-card rounded-2xl p-4 sm:p-5">
                    <div className="flex flex-wrap items-center justify-between gap-3 sm:gap-4 mb-4">
                      <div>
                        <h3 className="font-display text-base font-bold text-white flex items-center gap-2">
                          <Trophy className="w-4 h-4 text-amber-400 shrink-0" />
                          <span>Select &amp; Join a Promotional Draw ({promotions.length})</span>
                        </h3>
                        <p className="text-xs text-slate-400 mt-0.5">
                          Choose any open draw below to scan a ticket/voucher or buy a ticket to join
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => navigateTab('promotions')}
                        className="text-xs font-semibold text-sky-400 hover:text-sky-300 inline-flex items-center gap-1 cursor-pointer py-1"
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
                      <>
                        <div className="md:hidden space-y-3">
                          {promotions.map((draw) => {
                            const badge = STATUS_BADGES[draw.status];
                            const joinable = isDrawJoinable(draw.status);
                            return (
                              <div
                                key={draw.id}
                                onClick={() => openDrawDetail(draw, 'buy')}
                                className="rounded-xl bg-slate-950/75 border border-slate-800 p-3.5 space-y-3 cursor-pointer hover:border-sky-500/40 transition-colors"
                              >
                                <div className="flex items-start justify-between gap-2">
                                  <div className="min-w-0">
                                    <p className="font-semibold text-sm text-white break-words">
                                      {draw.title}
                                    </p>
                                    <p className="text-[11px] font-mono-tabular text-slate-400 mt-0.5">
                                      {draw.campaignCode} · {draw.drawType}
                                    </p>
                                  </div>
                                  <span
                                    className={`px-2 py-0.5 rounded text-[11px] font-semibold shrink-0 ${badge.className}`}
                                  >
                                    {badge.label}
                                  </span>
                                </div>

                                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 text-[11px] rounded-lg bg-slate-900/70 border border-slate-800/80 p-2.5">
                                  <div className="min-w-0">
                                    <span className="text-slate-400 block">Start</span>
                                    <span className="font-mono-tabular text-slate-200 font-semibold">
                                      {formatDate(draw.startDate)}
                                    </span>
                                  </div>
                                  <div className="min-w-0 text-right sm:text-left">
                                    <span className="text-slate-400 block">Close</span>
                                    <span className="font-mono-tabular text-slate-200 font-semibold">
                                      {formatDate(draw.closeDate)}
                                    </span>
                                  </div>
                                  <div className="col-span-2 sm:col-span-1 min-w-0 sm:text-right pt-1.5 sm:pt-0 border-t border-slate-800/70 sm:border-t-0">
                                    <span className="text-slate-400 block">Draw</span>
                                    <span className="font-mono-tabular text-amber-300 font-semibold break-words">
                                      {formatDrawDateDisplay(
                                        draw.drawDate,
                                        draw.drawScheduleMode,
                                        draw.drawWeekdays
                                      )}
                                    </span>
                                  </div>
                                </div>

                                <div
                                  className="flex flex-wrap items-center justify-between gap-2 pt-1"
                                  onClick={(e) => e.stopPropagation()}
                                >
                                  <div className="flex items-center gap-2">
                                    {draw.myEntry && (
                                      <span className="inline-flex items-center gap-1 px-2 py-1 rounded bg-emerald-950/80 border border-emerald-500/40 text-[11px] font-semibold text-emerald-200">
                                        <CircleCheck className="w-3 h-3" />
                                        {draw.myEntry.ticketCount} tickets
                                      </span>
                                    )}
                                  </div>
                                  <div className="flex items-center gap-2 ml-auto">
                                    <button
                                      type="button"
                                      onClick={() => setRulesModalDraw(draw)}
                                      className="min-h-[38px] px-3 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-xs font-semibold text-slate-200 cursor-pointer"
                                    >
                                      Rules
                                    </button>
                                    <button
                                      type="button"
                                      disabled={!joinable}
                                      onClick={() => openDrawDetail(draw, 'buy')}
                                      className={`min-h-[38px] px-3.5 py-2 rounded-lg text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50 ${
                                        joinable
                                          ? 'betlink-gold-btn'
                                          : 'bg-slate-800 text-slate-400 border border-slate-700'
                                      }`}
                                    >
                                      <Ticket className="w-3.5 h-3.5" />
                                      <span>
                                        {joinable
                                          ? draw.myEntry
                                            ? 'Add / Scan'
                                            : 'Select & Join'
                                          : 'Closed'}
                                      </span>
                                    </button>
                                  </div>
                                </div>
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
                              {promotions.map((draw) => {
                                const badge = STATUS_BADGES[draw.status];
                                const joinable = isDrawJoinable(draw.status);
                                return (
                                  <tr
                                    key={draw.id}
                                    onClick={() => openDrawDetail(draw, 'buy')}
                                    className="hover:bg-slate-900/50 transition-colors cursor-pointer"
                                  >
                                    <td className="py-3 pr-3 font-semibold text-white">
                                      <div className="truncate max-w-[200px]">{draw.title}</div>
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
                                    <td
                                      className="py-3 pl-3 text-right whitespace-nowrap"
                                      onClick={(e) => e.stopPropagation()}
                                    >
                                      <div className="inline-flex items-center justify-end gap-2">
                                        {draw.myEntry && (
                                          <span className="inline-flex items-center gap-1 px-2 py-1 rounded bg-emerald-950/80 border border-emerald-500/40 text-[11px] font-semibold text-emerald-200">
                                            <CircleCheck className="w-3 h-3" />
                                            {draw.myEntry.ticketCount}
                                          </span>
                                        )}
                                        <button
                                          type="button"
                                          onClick={() => setRulesModalDraw(draw)}
                                          className="px-2.5 py-1 rounded bg-slate-800 hover:bg-slate-700 border border-slate-700 text-xs font-semibold text-slate-200 cursor-pointer"
                                        >
                                          Rules
                                        </button>
                                        <button
                                          type="button"
                                          disabled={!joinable}
                                          onClick={() => openDrawDetail(draw, 'buy')}
                                          className={`px-3 py-1 rounded text-xs font-bold inline-flex items-center gap-1 cursor-pointer disabled:opacity-50 ${
                                            joinable
                                              ? 'betlink-gold-btn'
                                              : 'bg-slate-800 text-slate-400 border border-slate-700'
                                          }`}
                                        >
                                          <Ticket className="w-3.5 h-3.5" />
                                          <span>
                                            {joinable
                                              ? draw.myEntry
                                                ? 'Add / Scan'
                                                : 'Select & Join'
                                              : 'Closed'}
                                          </span>
                                        </button>
                                      </div>
                                    </td>
                                  </tr>
                                );
                              })}
                            </tbody>
                          </table>
                        </div>
                      </>
                    )}
                  </section>
                </div>
              )}

              {activeTab === 'promotions' && (
                <section className="space-y-4">
                  {promotions.length > 0 && (
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <div className="flex items-center gap-1 p-1 rounded-xl bg-slate-950/80 border border-slate-800 overflow-x-auto max-w-full">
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
                            className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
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
                    <div className="betlink-card rounded-2xl p-8 sm:p-10 text-center space-y-2">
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
                    <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4 sm:gap-5">
                      {promotions
                        .filter((p) => promoFilter === 'all' || p.status === promoFilter)
                        .map((promo) => {
                          const badge = STATUS_BADGES[promo.status];
                          const isActive = promo.status === 'active';
                          return (
                            <article
                              key={promo.id}
                              onClick={() => openDrawDetail(promo, 'buy')}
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
                                <div className="absolute top-2.5 left-2.5 right-2.5 z-30 flex items-center justify-between gap-2">
                                  <span
                                    className={`px-2 py-0.5 rounded-md text-[11px] sm:text-xs font-semibold ${badge.className}`}
                                  >
                                    {badge.label}
                                  </span>
                                  <span className="px-2 py-0.5 rounded-md text-[11px] sm:text-xs font-mono-tabular bg-slate-950/90 text-sky-300 border border-slate-700/70">
                                    {promo.campaignCode}
                                  </span>
                                </div>
                              </div>

                              <div className="p-3.5 sm:p-4 flex-1 flex flex-col justify-between gap-3">
                                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 text-[11px] sm:text-xs rounded-xl bg-slate-950/70 border border-slate-800/80 p-2.5 sm:p-3">
                                  <div className="col-span-2 sm:col-span-1 min-w-0 pb-1.5 sm:pb-0 border-b border-slate-800/70 sm:border-b-0">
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
                                    <span className="text-slate-100 font-mono-tabular font-semibold">
                                      {formatDate(promo.closeDate)}
                                    </span>
                                  </div>
                                  <div className="min-w-0 text-right">
                                    <span className="text-slate-400 block truncate">
                                      {getDrawEntryBadge(promo).label}
                                    </span>
                                    <span className="text-emerald-300 font-mono-tabular font-semibold">
                                      {getDrawEntryBadge(promo).value}
                                    </span>
                                  </div>
                                </div>

                                <div className="pt-2 border-t border-slate-800/80 flex items-center justify-start">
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
                  <div className="px-4 sm:px-5 py-3.5 sm:py-4 border-b border-slate-800 flex items-center justify-between gap-2">
                    <h2 className="font-display text-base font-bold text-white">
                      My Promotional Draw Entries
                    </h2>
                    <span className="text-xs text-slate-400 font-mono-tabular shrink-0">
                      {overview?.myEntries.length ?? 0} records
                    </span>
                  </div>
                  {overview && overview.myEntries.length === 0 ? (
                    <div className="p-8 sm:p-10 text-center text-sm text-slate-400">
                      You have not entered any promotional draws yet. Select an active promotion to
                      register your entry.
                    </div>
                  ) : (
                    <>
                      <div className="md:hidden divide-y divide-slate-800/70">
                        {overview?.myEntries.map((entry) => (
                          <div key={entry.id} className="p-4 space-y-2.5 text-xs">
                            <div className="flex items-start justify-between gap-2">
                              <div className="min-w-0">
                                <p className="font-semibold text-sm text-white break-words">
                                  {entry.drawTitle}
                                </p>
                                <p className="text-[11px] text-slate-400 font-mono-tabular mt-0.5">
                                  {entry.campaignCode} · {entry.cycleLabel}
                                </p>
                              </div>
                              {entry.eligible ? (
                                <span className="px-2 py-0.5 rounded text-[11px] font-semibold bg-emerald-950/80 text-emerald-300 border border-emerald-500/40 shrink-0">
                                  Eligible
                                </span>
                              ) : (
                                <span className="px-2 py-0.5 rounded text-[11px] font-semibold bg-red-950/80 text-red-300 border border-red-500/40 shrink-0">
                                  Ineligible
                                </span>
                              )}
                            </div>

                            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 rounded-lg bg-slate-950/60 border border-slate-800/80 p-2.5">
                              <div className="col-span-2 sm:col-span-1 min-w-0 pb-1.5 sm:pb-0 border-b border-slate-800/70 sm:border-b-0">
                                <span className="text-slate-400 block text-[10px]">Ticket Ref</span>
                                <span className="font-mono-tabular text-sky-300 font-semibold break-all">
                                  {entry.externalRef}
                                </span>
                              </div>
                              <div className="min-w-0">
                                <span className="text-slate-400 block text-[10px]">Tickets</span>
                                <span className="font-mono-tabular text-white font-semibold">
                                  {entry.ticketCount}
                                </span>
                              </div>
                              <div className="min-w-0 text-right">
                                <span className="text-slate-400 block text-[10px]">Draw Date</span>
                                <span className="font-mono-tabular text-slate-300">
                                  {formatDate(entry.drawDate)}
                                </span>
                              </div>
                            </div>

                            <div className="flex items-center justify-between pt-0.5">
                              <span className="text-slate-400">Outcome</span>
                              {entry.isWinner ? (
                                <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded bg-amber-500/20 text-amber-300 border border-amber-400/40 font-bold">
                                  <Award className="w-3.5 h-3.5" />
                                  Confirmed Winner
                                </span>
                              ) : (
                                <span className="text-slate-300 capitalize">
                                  Draw {entry.drawStatus}
                                </span>
                              )}
                            </div>
                          </div>
                        ))}
                      </div>

                      <div className="hidden md:block overflow-x-auto">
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
                    </>
                  )}
                </section>
              )}

              {activeTab === 'results' && (
                <section className="betlink-card rounded-2xl overflow-hidden">
                  <div className="px-4 sm:px-5 py-3.5 sm:py-4 border-b border-slate-800 flex items-center justify-between gap-2">
                    <div className="min-w-0">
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
                    <div className="p-8 sm:p-10 text-center text-sm text-slate-400">
                      No finalized winners have been published yet.
                    </div>
                  ) : (
                    <>
                      <div className="md:hidden divide-y divide-slate-800/70">
                        {overview?.publicResults.map((res) => (
                          <div key={res.id} className="p-4 space-y-2 text-xs">
                            <div className="flex items-start justify-between gap-2">
                              <div className="min-w-0">
                                <p className="font-semibold text-sm text-white break-words">
                                  {res.drawTitle}
                                </p>
                                <p className="text-[11px] text-slate-400 font-mono-tabular">
                                  {res.campaignCode} · {res.cycleLabel}
                                </p>
                              </div>
                              <span className="font-mono-tabular text-amber-300 font-bold shrink-0">
                                {res.prizeValue}
                              </span>
                            </div>

                            <p className="text-slate-200 font-medium break-words">{res.prizeTitle}</p>

                            <div className="rounded-lg bg-slate-950/60 border border-slate-800/80 p-2.5 flex flex-wrap items-center justify-between gap-2">
                              <span className="text-slate-200 min-w-0 break-words">
                                {res.winnerDisplay}{' '}
                                <span className="text-slate-400 font-mono-tabular">
                                  ({res.entrantRef})
                                </span>
                              </span>
                              <span className="font-mono-tabular text-slate-400 text-[11px] shrink-0">
                                {formatDateTime(res.finalizedAt)}
                              </span>
                            </div>

                            <p className="font-mono-tabular text-[11px] text-sky-300 break-all">
                              Receipt: {res.auditReceiptHash.slice(0, 16)}…
                            </p>
                          </div>
                        ))}
                      </div>

                      <div className="hidden md:block overflow-x-auto">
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
                    </>
                  )}
                </section>
              )}
            </>
          )}
        </main>
      </div>

      {joinModalOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Join promotional draw"
          className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-black/80 backdrop-blur-xs overflow-y-auto"
        >
          <canvas ref={canvasRef} className="hidden" />
          <div className="w-full max-w-lg max-h-[92dvh] overflow-y-auto betlink-card rounded-2xl p-4 sm:p-6 space-y-4 my-auto border border-sky-400/35">
            <div className="flex items-start justify-between gap-3 border-b border-slate-800 pb-3">
              <div className="min-w-0">
                <p className="text-xs font-mono-tabular text-amber-300">
                  SELECT &amp; JOIN DRAW
                </p>
                <h3 className="font-display text-base sm:text-lg font-bold text-white">
                  Scan Ticket / Voucher or Buy Ticket
                </h3>
              </div>
              <button
                type="button"
                onClick={closeJoinModal}
                aria-label="Close join draw dialog"
                className="min-h-[40px] min-w-[40px] inline-flex items-center justify-center p-2 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 cursor-pointer shrink-0"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {joinableDraws.length === 0 ? (
              <div className="rounded-xl bg-slate-950/70 border border-slate-800 p-6 text-center text-sm text-slate-300">
                No promotional draws are currently open for entry.
              </div>
            ) : (
              <>
                <div>
                  <label
                    htmlFor="punter-select-draw"
                    className="block text-xs font-semibold text-slate-300 mb-1.5"
                  >
                    Selected Promotional Draw
                  </label>
                  <select
                    id="punter-select-draw"
                    value={selectedJoinDraw?.id || ''}
                    onChange={(e) => {
                      setSelectedJoinDrawId(e.target.value);
                      setScanError(null);
                      setScanResult(null);
                      setBuyError(null);
                      setBuyReceipt(null);
                    }}
                    className="w-full min-w-0 rounded-lg bg-slate-950/90 border border-slate-700 px-3 py-2.5 text-sm text-white focus:outline-none focus:border-amber-400"
                  >
                    {joinableDraws.map((d) => (
                      <option key={d.id} value={d.id}>
                        {d.title} ({d.campaignCode}) · {STATUS_BADGES[d.status].label}
                      </option>
                    ))}
                  </select>
                </div>

                {selectedJoinDraw && (
                  <div className="rounded-xl bg-slate-950/75 border border-slate-800 px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs">
                    <div className="min-w-0 flex-1">
                      <p className="font-semibold text-white break-words">{selectedJoinDraw.title}</p>
                      <p className="text-[11px] text-slate-400 font-mono-tabular break-words">
                        {selectedJoinDraw.campaignCode} · Draw:{' '}
                        {formatDrawDateDisplay(
                          selectedJoinDraw.drawDate,
                          selectedJoinDraw.drawScheduleMode,
                          selectedJoinDraw.drawWeekdays
                        )}
                      </p>
                    </div>
                    {selectedJoinDraw.prizes[0] && (
                      <span className="px-2.5 py-1 rounded-md bg-amber-500/15 border border-amber-400/35 text-amber-300 font-semibold shrink-0">
                        {selectedJoinDraw.prizes[0].valueDisplay}
                      </span>
                    )}
                  </div>
                )}

                <div className="grid grid-cols-2 gap-1.5 sm:gap-2 p-1 rounded-xl bg-slate-950/85 border border-slate-800">
                  <button
                    type="button"
                    onClick={() => {
                      setJoinMode('scan');
                      setBuyError(null);
                    }}
                    className={`min-h-[42px] py-2 px-2 sm:px-3 rounded-lg text-[11px] sm:text-xs font-bold inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer min-w-0 ${
                      joinMode === 'scan'
                        ? 'betlink-gold-btn'
                        : 'text-slate-300 hover:text-white hover:bg-slate-800/70'
                    }`}
                  >
                    <QrCode className="w-4 h-4 shrink-0" />
                    <span className="truncate">Scan Ticket</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      stopCamera();
                      setJoinMode('buy');
                      setScanError(null);
                    }}
                    className={`min-h-[42px] py-2 px-2 sm:px-3 rounded-lg text-[11px] sm:text-xs font-bold inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer min-w-0 ${
                      joinMode === 'buy'
                        ? 'betlink-gold-btn'
                        : 'text-slate-300 hover:text-white hover:bg-slate-800/70'
                    }`}
                  >
                    <Ticket className="w-4 h-4 shrink-0" />
                    <span className="truncate">Buy Ticket</span>
                  </button>
                </div>

                {joinMode === 'scan' ? (
                  <div className="space-y-3">
                    <div className="relative rounded-xl overflow-hidden bg-slate-950 border border-sky-500/30 aspect-video flex flex-col items-center justify-center p-4 text-center">
                      {cameraActive ? (
                        <>
                          <video
                            ref={videoRef}
                            playsInline
                            muted
                            className="absolute inset-0 w-full h-full object-cover"
                          />
                          <div className="relative z-10 w-44 h-28 border-2 border-amber-400/85 rounded-lg shadow-[0_0_0_9999px_rgba(3,9,23,0.45)] flex items-center justify-center">
                            <div className="w-full h-0.5 bg-sky-400/90 animate-pulse" />
                          </div>
                        </>
                      ) : (
                        <div className="space-y-2">
                          <QrCode className="w-10 h-10 text-sky-400 mx-auto" />
                          <p className="text-xs text-slate-300 max-w-xs">
                            Start your camera to scan a ticket or voucher QR/barcode, upload an
                            image, or enter the code below.
                          </p>
                        </div>
                      )}
                    </div>

                    {scanWarning && (
                      <p className="text-[11px] text-amber-300 bg-amber-950/40 border border-amber-500/30 rounded-lg px-3 py-2">
                        {scanWarning}
                      </p>
                    )}

                    {scanInfo && (
                      <p className="text-[11px] text-sky-300 font-mono-tabular text-center">
                        {scanInfo}
                      </p>
                    )}

                    <div className="grid grid-cols-1 min-[360px]:grid-cols-2 gap-2.5">
                      {cameraActive ? (
                        <button
                          type="button"
                          onClick={stopCamera}
                          className="min-h-[40px] py-2 px-3 rounded-xl bg-red-950/75 hover:bg-red-900/80 border border-red-500/40 text-xs font-semibold text-red-200 inline-flex items-center justify-center gap-1.5 cursor-pointer"
                        >
                          <CameraOff className="w-4 h-4 shrink-0" />
                          <span>Stop Camera</span>
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={handleStartCamera}
                          className="min-h-[40px] betlink-blue-btn py-2 px-3 rounded-xl text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer"
                        >
                          <Camera className="w-4 h-4 shrink-0" />
                          <span>Start Camera</span>
                        </button>
                      )}

                      <label className="min-h-[40px] py-2 px-3 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-600/60 text-xs font-semibold text-white inline-flex items-center justify-center gap-1.5 cursor-pointer">
                        <ImageUp className="w-4 h-4 text-amber-400 shrink-0" />
                        <span>Scan Image</span>
                        <input
                          type="file"
                          accept="image/*"
                          capture="environment"
                          onChange={handleImageScan}
                          className="hidden"
                        />
                      </label>
                    </div>

                    <form onSubmit={handleVerifyEntry} className="space-y-3">
                      <div>
                        <label
                          htmlFor="punter-scan-code-input"
                          className="block text-xs text-slate-300 mb-1.5"
                        >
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
                            scanResult.eligible
                              ? 'border-emerald-500/40'
                              : 'border-amber-500/40'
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
                                {scanResult.kind === 'voucher'
                                  ? 'Joined via Voucher'
                                  : 'Joined via Ticket'}{' '}
                                · {scanResult.code}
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

                      <div className="flex flex-wrap items-center justify-end gap-2.5 pt-1">
                        <button
                          type="button"
                          onClick={closeJoinModal}
                          className="min-h-[40px] px-3.5 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs font-semibold text-white cursor-pointer"
                        >
                          {scanResult?.eligible ? 'Done' : 'Cancel'}
                        </button>
                        {scanResult?.eligible ? (
                          <button
                            type="button"
                            onClick={() => {
                              closeJoinModal();
                              navigateTab('entries');
                            }}
                            className="min-h-[40px] betlink-blue-btn px-4 py-2 rounded-lg text-xs font-bold cursor-pointer"
                          >
                            View My Entries
                          </button>
                        ) : (
                          <button
                            type="submit"
                            disabled={scanVerifying}
                            className="min-h-[40px] betlink-gold-btn px-4 py-2 rounded-lg text-xs font-bold cursor-pointer disabled:opacity-60"
                          >
                            {scanVerifying ? 'Joining...' : 'Verify & Join Draw'}
                          </button>
                        )}
                      </div>
                    </form>
                  </div>
                ) : (
                  <form onSubmit={handleBuyTicketSubmit} className="space-y-3.5">
                    <div>
                      <label
                        htmlFor="punter-ticket-qty"
                        className="block text-xs text-slate-300 mb-1.5"
                      >
                        Number of Tickets
                      </label>
                      <div className="flex items-center gap-2 flex-wrap">
                        {[1, 2, 5, 10].map((qty) => (
                          <button
                            key={qty}
                            type="button"
                            onClick={() => setBuyTicketCount(qty)}
                            className={`min-h-[40px] px-3 py-2 sm:py-1.5 rounded-lg text-xs font-bold font-mono-tabular border cursor-pointer transition-colors ${
                              buyTicketCount === qty
                                ? 'bg-sky-600 border-sky-400 text-white'
                                : 'bg-slate-900 border-slate-700 text-slate-300 hover:text-white'
                            }`}
                          >
                            {qty}x
                          </button>
                        ))}
                        <input
                          id="punter-ticket-qty"
                          type="number"
                          min={1}
                          max={100}
                          required
                          value={buyTicketCount}
                          onChange={(e) =>
                            setBuyTicketCount(
                              Math.min(100, Math.max(1, Number(e.target.value) || 1))
                            )
                          }
                          className="flex-1 min-w-[76px] min-h-[40px] rounded-lg bg-slate-950/90 border border-slate-700 px-3 py-2 sm:py-1.5 text-sm text-white font-mono-tabular focus:outline-none focus:border-amber-400"
                        />
                      </div>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div>
                        <label
                          htmlFor="punter-buy-name"
                          className="block text-xs text-slate-300 mb-1"
                        >
                          Your Name (Optional)
                        </label>
                        <input
                          id="punter-buy-name"
                          type="text"
                          value={buyFullName}
                          onChange={(e) => setBuyFullName(e.target.value)}
                          placeholder="Full name"
                          className="w-full rounded-lg bg-slate-950/90 border border-slate-700 px-3 py-2 text-xs text-white placeholder:text-slate-500 focus:outline-none focus:border-amber-400"
                        />
                      </div>
                      <div>
                        <label
                          htmlFor="punter-buy-phone"
                          className="block text-xs text-slate-300 mb-1"
                        >
                          Phone Number (Optional)
                        </label>
                        <input
                          id="punter-buy-phone"
                          type="tel"
                          value={buyPhone}
                          onChange={(e) => setBuyPhone(e.target.value)}
                          placeholder="For winner notification"
                          className="w-full rounded-lg bg-slate-950/90 border border-slate-700 px-3 py-2 text-xs text-white placeholder:text-slate-500 focus:outline-none focus:border-amber-400"
                        />
                      </div>
                    </div>

                    {!buyReceipt && <TicketPackVisual count={buyTicketCount} compact />}

                    {buyError && (
                      <div
                        role="alert"
                        className="rounded-lg bg-red-950/70 border border-red-500/40 px-3 py-2 text-xs text-red-200"
                      >
                        {buyError}
                      </div>
                    )}

                    {buyReceipt && (
                      <div className="rounded-xl bg-emerald-950/60 border border-emerald-500/40 p-3.5 space-y-1.5 text-xs">
                        <div className="flex items-center justify-between gap-2 text-emerald-300 font-semibold">
                          <span className="inline-flex items-center gap-1.5">
                            <CircleCheck className="w-4 h-4" />
                            <span>Ticket Purchased &amp; Joined Draw</span>
                          </span>
                          <span className="font-mono-tabular text-amber-300 font-bold">
                            {buyReceipt.ticketCount}{' '}
                            {buyReceipt.ticketCount === 1 ? 'ticket' : 'tickets'}
                          </span>
                        </div>
                        <p className="text-white font-semibold">
                          {buyReceipt.drawTitle}{' '}
                          <span className="font-mono-tabular text-sky-300">
                            ({buyReceipt.campaignCode})
                          </span>
                        </p>
                        <p className="text-slate-300">
                          Ticket Reference:{' '}
                          <strong className="font-mono-tabular text-amber-300">
                            {buyReceipt.externalRef}
                          </strong>
                        </p>
                      </div>
                    )}

                    <div className="flex flex-wrap items-center justify-end gap-2.5 pt-1">
                      <button
                        type="button"
                        onClick={closeJoinModal}
                        className="min-h-[40px] px-3.5 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs font-semibold text-white cursor-pointer"
                      >
                        {buyReceipt ? 'Done' : 'Cancel'}
                      </button>
                      {buyReceipt ? (
                        <button
                          type="button"
                          onClick={() => {
                            closeJoinModal();
                            navigateTab('entries');
                          }}
                          className="min-h-[40px] betlink-blue-btn px-4 py-2 rounded-lg text-xs font-bold cursor-pointer"
                        >
                          View My Entries
                        </button>
                      ) : (
                        <button
                          type="submit"
                          disabled={buyingTicket}
                          className="min-h-[40px] betlink-gold-btn px-4 py-2 rounded-lg text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
                        >
                          <Ticket className="w-4 h-4 shrink-0" />
                          <span>
                            {buyingTicket
                              ? 'Issuing Ticket...'
                              : `Buy ${buyTicketCount} ${buyTicketCount === 1 ? 'Ticket' : 'Tickets'} & Join`}
                          </span>
                        </button>
                      )}
                    </div>
                  </form>
                )}
              </>
            )}
          </div>
        </div>
      )}

      {rulesModalDraw && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-black/75 backdrop-blur-xs overflow-y-auto">
          <div className="w-full max-w-lg max-h-[92dvh] overflow-y-auto my-auto betlink-card rounded-2xl p-4 sm:p-6 space-y-4">
            <div className="flex items-start justify-between gap-3 border-b border-slate-800 pb-3">
              <div className="min-w-0">
                <p className="text-xs font-mono-tabular text-sky-300">
                  {rulesModalDraw.campaignCode}
                </p>
                <h3 className="font-display text-base sm:text-lg font-bold text-white break-words">
                  {rulesModalDraw.title} · Official Rules
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setRulesModalDraw(null)}
                aria-label="Close rules dialog"
                className="min-h-[40px] min-w-[40px] inline-flex items-center justify-center p-2 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 cursor-pointer shrink-0"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="max-h-72 overflow-y-auto text-xs sm:text-sm text-slate-200 whitespace-pre-wrap leading-relaxed bg-slate-950/60 border border-slate-800 rounded-xl p-3.5 sm:p-4">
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
